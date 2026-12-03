/**
 * 高德 JS API 2.0 免费原生 WebGL 全域三维数字孪生引擎（基于 AMap.GLCustomLayer）。
 * - 零第三方 3D 库依赖、零高德付费接口调用、严格不叠加太阳动态光照；
 * - 双层级无缝融合架构：
 *   1) 宏观俯瞰（zoom < 15.2，高德未下发建筑矢量瓦片区间）：绘制全县 5,400+ 栋宏观白模建筑群，
 *      随缩放至街区级（zoom 14.8 → 15.5）自动平滑淡出，把街区/小区舞台 100% 交给高德原生 1:1 真实 3D 建筑
 *      （AMap.Buildings），彻底杜绝假楼压真楼、假湖压小区问题；
 *   2) 全缩放指挥视觉特效（始终在线，可按图层开关独立控制）：
 *      - 夏津县界 3D 立体发光围栏幕墙（Glow Border Wall，882 km² 版图浮雕质感）；
 *      - 3D 垂直全息风险光柱 + 地面扩散脉冲波纹环（支持全县镇街及具体村社/楼宇聚焦锁定）；
 *      - 3D 空间抛物线动态流光督办飞线（从县纪委监委主楼跃出，流星光束实时流向各高危片区/疑点）。
 */
import { towns } from '@/mock/geo'
import { countyOutlineLngLat, XIAJIN_CENTER, XIAJIN_HQ_LNGLAT, type MapPoint } from '@/mock/xiajin-map'
import { getXiajinScene, type BuildingFootprint, type LandscapeZone, type TreeClusterPoint } from '@/mock/xiajin-buildings'

export interface RiskBeaconInput {
  id: string
  lngLat: MapPoint
  level: 'high' | 'mid' | 'low' | 'done'
  heightWeight: number // 0.4..1.8
  focused?: boolean
}

export interface ArcTargetInput {
  lngLat: MapPoint
  level: 'high' | 'mid' | 'focus'
}

// ── Shader 1：宏观三维楼宇白模 + 景观水系 + 三色树阵（町态移入顶点着色器，零逐像素循环） ──
const BLD_VERT_SRC = `
  precision highp float;
  attribute vec3 aPos;
  attribute vec3 aNorm;
  attribute vec3 aMeta; // x: heightRatio(0..1), y: matKind(0..9), z: townIndex(-1..14)

  uniform mat4 uMVP;
  uniform float uHeightScale;
  uniform float uTownState[15];

  varying vec3 vNorm;
  varying vec3 vMeta;
  varying float vWorldZ;
  varying vec2 vWorldXY;
  varying float vTownState;

  float getTownState(int idx) {
    for (int i = 0; i < 15; i++) {
      if (i == idx) return uTownState[i];
    }
    return 0.0;
  }

  void main() {
    float z = aPos.z * uHeightScale;
    int tIdx = int(aMeta.z + 0.5);
    vNorm = aNorm;
    vMeta = aMeta;
    vWorldZ = aPos.z;
    vWorldXY = aPos.xy;
    vTownState = tIdx >= 0 ? getTownState(tIdx) : 0.0;
    gl_Position = uMVP * vec4(aPos.x, aPos.y, z, 1.0);
  }
`

const BLD_FRAG_SRC = `
  precision highp float;
  varying vec3 vNorm;
  varying vec3 vMeta;
  varying float vWorldZ;
  varying vec2 vWorldXY;
  varying float vTownState;

  uniform float uDark;
  uniform float uFogAmount;
  uniform float uOpacity;
  uniform float uHasSelection;
  uniform float uFocusedBuilding;

  void main() {
    float hRatio = vMeta.x;
    int kind = int(vMeta.y + 0.5);
    bool isDark = uDark > 0.5;
    vec3 norm = normalize(vNorm);

    float tState = vTownState;
    bool isRoof = norm.z > 0.65;
    bool isSlope = norm.z > 0.15 && norm.z <= 0.65;

    // ── 景观绿地、青瓷水系与三色立体微缩树阵（kind 5..9） ──
    if (kind >= 5) {
      vec3 lCol;
      float sunLight = clamp(0.56 + 0.28 * norm.x - 0.18 * norm.y + 0.34 * norm.z, 0.25, 1.0);
      if (kind == 5) {
        float patchVar = 0.5 + 0.5 * sin(vWorldXY.x * 0.008) * cos(vWorldXY.y * 0.008);
        vec3 gA = isDark ? vec3(0.11, 0.22, 0.20) : vec3(0.79, 0.87, 0.74);
        vec3 gB = isDark ? vec3(0.15, 0.28, 0.24) : vec3(0.85, 0.91, 0.80);
        lCol = mix(gA, gB, patchVar) * mix(0.84, 1.0, norm.z);
      } else if (kind == 6) {
        // 惠津湖青瓷水系（纯空间纹理微光，零空闲帧重绘开销）
        float wave = 0.5 + 0.5 * sin(vWorldXY.x * 0.015) * cos(vWorldXY.y * 0.015);
        vec3 wBase = isDark ? vec3(0.10, 0.23, 0.35) : vec3(0.65, 0.80, 0.85);
        vec3 wHi = isDark ? vec3(0.22, 0.44, 0.58) : vec3(0.84, 0.93, 0.95);
        lCol = mix(wBase, wHi, smoothstep(0.60, 1.0, wave) * (isDark ? 0.36 : 0.40));
      } else if (kind == 7) {
        vec3 sh = isDark ? vec3(0.11, 0.23, 0.19) : vec3(0.29, 0.45, 0.33);
        vec3 hi = isDark ? vec3(0.24, 0.44, 0.35) : vec3(0.49, 0.66, 0.51);
        lCol = mix(sh, hi, sunLight);
      } else if (kind == 8) {
        vec3 sh = isDark ? vec3(0.16, 0.30, 0.24) : vec3(0.42, 0.56, 0.40);
        vec3 hi = isDark ? vec3(0.32, 0.52, 0.40) : vec3(0.64, 0.77, 0.59);
        lCol = mix(sh, hi, sunLight);
      } else {
        vec3 sh = isDark ? vec3(0.40, 0.34, 0.19) : vec3(0.65, 0.56, 0.33);
        vec3 hi = isDark ? vec3(0.68, 0.59, 0.34) : vec3(0.86, 0.78, 0.52);
        lCol = mix(sh, hi, sunLight);
      }
      if (uFogAmount > 0.01) {
        vec3 fogColor = isDark ? vec3(0.12, 0.18, 0.28) : vec3(0.88, 0.91, 0.93);
        lCol = mix(lCol, fogColor, uFogAmount * 0.32);
      }
      gl_FragColor = vec4(lCol, uOpacity * (kind == 6 ? 0.90 : 0.96));
      return;
    }

    float sideTone = 0.52 + 0.25 * norm.x - 0.18 * norm.y;
    float ao = mix(0.78, 1.0, clamp(hRatio, 0.0, 1.0));

    vec3 roofCol;
    vec3 wallA;
    vec3 wallB;

    if (isDark) {
      // 墨蓝夜景：沉稳黛蓝住宅 + 暖灰商办 + 青瓷经开 + 朱砂县纪委 + 黛青公建
      roofCol = vec3(0.24, 0.34, 0.48);
      wallA = vec3(0.17, 0.25, 0.38);
      wallB = vec3(0.10, 0.16, 0.26);
      if (kind == 1) {
        roofCol = vec3(0.32, 0.40, 0.52);
        wallA = vec3(0.22, 0.29, 0.40);
        wallB = vec3(0.13, 0.19, 0.28);
      } else if (kind == 2) {
        roofCol = vec3(0.22, 0.46, 0.44);
        wallA = vec3(0.15, 0.33, 0.34);
        wallB = vec3(0.09, 0.21, 0.23);
      } else if (kind == 3) {
        roofCol = vec3(0.78, 0.25, 0.27);
        wallA = vec3(0.38, 0.32, 0.30);
        wallB = vec3(0.23, 0.19, 0.20);
      } else if (kind == 4) {
        roofCol = vec3(0.30, 0.42, 0.54);
        wallA = vec3(0.20, 0.29, 0.40);
        wallB = vec3(0.12, 0.19, 0.28);
      }
    } else {
      // 宣瓷日景：象牙住宅 + 暖米石材商办 + 青瓷经开厂房 + 朱砂鎏金县纪委 + 黛青屋顶公建
      roofCol = vec3(0.99, 0.98, 0.94);
      wallA = vec3(0.93, 0.89, 0.84);
      wallB = vec3(0.81, 0.77, 0.71);
      if (kind == 1) {
        roofCol = vec3(0.96, 0.92, 0.84);
        wallA = vec3(0.90, 0.84, 0.75);
        wallB = vec3(0.76, 0.70, 0.62);
      } else if (kind == 2) {
        roofCol = vec3(0.60, 0.77, 0.73);
        wallA = vec3(0.91, 0.95, 0.94);
        wallB = vec3(0.76, 0.84, 0.82);
      } else if (kind == 3) {
        roofCol = vec3(0.74, 0.21, 0.23);
        wallA = vec3(0.90, 0.86, 0.80);
        wallB = vec3(0.75, 0.71, 0.65);
      } else if (kind == 4) {
        roofCol = vec3(0.50, 0.61, 0.68);
        wallA = vec3(0.94, 0.91, 0.86);
        wallB = vec3(0.81, 0.78, 0.73);
      }
    }

    vec3 col;
    if (isRoof) {
      col = roofCol;
    } else if (isSlope) {
      col = mix(wallA, roofCol, clamp(0.52 + 0.32 * norm.x + 0.24 * norm.z, 0.0, 1.0));
    } else {
      col = mix(wallB, wallA, clamp(sideTone, 0.0, 1.0)) * ao;
      if (vWorldZ > 12.0 && hRatio > 0.06 && hRatio < 0.92) {
        float fl = fract(vWorldZ * 0.21);
        float groove = smoothstep(0.0, 0.16, fl) * (1.0 - smoothstep(0.82, 1.0, fl));
        col *= mix(isDark ? 0.90 : 0.955, 1.0, groove);
      }
      if (hRatio > 0.88) {
        float rim = smoothstep(0.88, 1.0, hRatio);
        vec3 rimCol = kind == 3 ? vec3(0.89, 0.77, 0.49) : roofCol;
        col = mix(col, rimCol, rim * (kind == 3 ? 0.72 : (isDark ? 0.46 : 0.34)));
      }
      if (isDark && vWorldZ > 15.0) {
        float floorBand = step(0.58, fract(vWorldZ * 0.21));
        float winMask = step(0.46, fract((vWorldXY.x + vWorldXY.y) * 0.048));
        float lit = floorBand * winMask * smoothstep(0.12, 0.28, hRatio) * (1.0 - smoothstep(0.88, 0.98, hRatio));
        vec3 winColor = kind == 2 ? vec3(0.42, 0.84, 0.78) : vec3(0.96, 0.83, 0.56);
        col += winColor * lit * 0.22;
      }
    }

    // 选中镇街仅做柔和象牙金提亮，不再给高危镇街压大红屋顶色块
    if (tState > 1.5) {
      vec3 focusTint = isDark ? vec3(0.95, 0.83, 0.58) : vec3(0.99, 0.94, 0.84);
      col = mix(col, focusTint, isRoof ? 0.14 : 0.08);
    }

    if (uFogAmount > 0.01) {
      vec3 fogColor = isDark ? vec3(0.12, 0.18, 0.28) : vec3(0.88, 0.91, 0.93);
      col = mix(col, fogColor, uFogAmount * mix(0.42, 0.18, clamp(hRatio, 0.0, 1.0)));
    }

    if (uFocusedBuilding > 0.5) {
      vec3 fCol = isRoof ? vec3(0.76, 0.20, 0.23) : mix(col, vec3(0.92, 0.80, 0.54), hRatio > 0.84 ? 0.72 : 0.24);
      col = mix(col, fCol, isRoof ? 0.88 : 0.72);
    }
    float alpha = uOpacity;
    if (uHasSelection > 0.5 && tState < 1.5) alpha *= 0.76;
    gl_FragColor = vec4(col, alpha);
  }
`

// ── Shader 2：指挥大屏 3D 特效着色器（县界立体光幕 / 3D 垂直风险光柱 / 地面脉冲波纹 / 3D 流光飞线） ──
const FX_VERT_SRC = `
  precision highp float;
  attribute vec3 aPos;
  attribute vec4 aColor;
  attribute vec3 aFx; // x: u/vProgress(0..1), y: type(0=wall, 1=pillar, 2=ring, 3=arc), z: phase/extra

  uniform mat4 uMVP;
  uniform float uFxZScale;

  varying vec4 vColor;
  varying vec3 vFx;

  void main() {
    float z = aPos.z * uFxZScale;
    vColor = aColor;
    vFx = aFx;
    gl_Position = uMVP * vec4(aPos.x, aPos.y, z, 1.0);
  }
`

const FX_FRAG_SRC = `
  precision highp float;
  varying vec4 vColor;
  varying vec3 vFx;

  uniform float uTime;
  uniform float uDark;

  void main() {
    float t = vFx.x;
    int fxType = int(vFx.y + 0.5);
    float phase = vFx.z;
    vec3 col = vColor.rgb;
    float alpha = vColor.a;

    if (fxType == 0) {
      // 3D 县界发光光幕围栏：底部实亮腰线 + 向上柔和渐隐 + 缓慢流动光纹
      float baseRim = smoothstep(0.14, 0.0, t);
      float fade = pow(1.0 - clamp(t, 0.0, 1.0), 1.65);
      float scan = 0.85 + 0.15 * sin(t * 14.0 - uTime * 2.2 + phase * 6.28);
      col = mix(col, vec3(1.0, 0.90, 0.66), baseRim * 0.55);
      alpha = alpha * (fade * scan + baseRim * 0.45);
    } else if (fxType == 1) {
      // 3D 垂直风险能量光柱：底实顶虚 + 向上流动脉冲条纹
      float fade = pow(1.0 - clamp(t, 0.0, 1.0), 1.35);
      float pulse = 0.78 + 0.22 * sin(t * 10.0 - uTime * 3.4 + phase);
      float core = smoothstep(0.18, 0.0, t);
      col = mix(col, vec3(1.0, 0.94, 0.78), core * 0.62);
      alpha = alpha * (fade * pulse + core * 0.35);
    } else if (fxType == 2) {
      // 地面脉冲扩散波纹环（t 为径向 0..1）
      float wave = fract(t * 2.0 - uTime * 0.55 + phase);
      float ring = smoothstep(0.72, 0.94, wave) * (1.0 - smoothstep(0.94, 1.0, wave));
      float outerFade = (1.0 - t) * smoothstep(0.08, 0.24, t);
      float edge = smoothstep(0.86, 0.96, t) * (1.0 - smoothstep(0.96, 1.0, t));
      alpha = alpha * (ring * outerFade * 1.4 + edge * 0.55);
    } else {
      // 3D 空间抛物线流光督办飞线（t 为 0 起点 -> 1 终点）
      float head = fract(uTime * 0.42 + phase);
      float dist = fract(head - t);
      // 亮流星头部 + 柔和拖尾
      float comet = exp(-dist * 9.0);
      float baseLine = 0.24;
      col = mix(col, vec3(1.0, 0.97, 0.82), comet * 0.85);
      alpha = alpha * (baseLine + comet * 0.95) * smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(0.94, 1.0, t));
    }

    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
  }
`

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type)
  if (!sh) return null
  gl.shaderSource(sh, src)
  gl.compileShader(sh)
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh)
    return null
  }
  return sh
}

function createProgram(gl: WebGLRenderingContext, vertSrc: string, fragSrc: string): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc)
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc)
  if (!vs || !fs) return null
  const prog = gl.createProgram()
  if (!prog) return null
  gl.attachShader(prog, vs)
  gl.attachShader(prog, fs)
  gl.linkProgram(prog)
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog)
    return null
  }
  return prog
}

export interface AmapBuildingLayerHandle {
  pause: () => void
  resume: () => void
  setInteracting: (active: boolean) => void
  layer: any
  setAppearance: (dark: boolean, fogAmount?: number) => void
  setVisible: (v: boolean) => void
  setFocusedBuilding: (building: BuildingFootprint | null) => void
  setFxOptions: (opts: { wall?: boolean; pillars?: boolean; arcs?: boolean }) => void
  setDynamicFx: (beacons: RiskBeaconInput[], arcs: ArcTargetInput[]) => void
  setTownStates: (selectedId: string, highIds: Set<string>) => void
  sync: (dark: boolean, fogAmount: number, selectedId: string, highIds: Set<string>, visible: boolean) => void
  destroy: () => void
}

const mvpScratch = new Float32Array(16)

function buildMvpFromCamera(params: any, gl: any): Float32Array | null {
  if (!params?.position || !params?.lookAt || !params?.up) return null
  const [ex, ey, ez] = params.position
  const [tx, ty, tz] = params.lookAt
  const [ux, uy, uz] = params.up
  const fov = Number(params.fov || 45)
  const near = Number(params.near || 1)
  const far = Number(params.far || 1e7)
  const aspect = Number(params.aspect) || ((gl.drawingBufferWidth || 1) / (gl.drawingBufferHeight || 1))

  let zx = ex - tx; let zy = ey - ty; let zz = ez - tz
  let len = Math.hypot(zx, zy, zz) || 1
  zx /= len; zy /= len; zz /= len
  let xx = uy * zz - uz * zy
  let xy = uz * zx - ux * zz
  let xz = ux * zy - uy * zx
  len = Math.hypot(xx, xy, xz) || 1
  xx /= len; xy /= len; xz /= len
  const yx = zy * xz - zz * xy
  const yy = zz * xx - zx * xz
  const yz = zx * xy - zy * xx

  const v0 = xx; const v1 = yx; const v2 = zx
  const v4 = xy; const v5 = yy; const v6 = zy
  const v8 = xz; const v9 = yz; const v10 = zz
  const v12 = -(xx * ex + xy * ey + xz * ez)
  const v13 = -(yx * ex + yy * ey + yz * ez)
  const v14 = -(zx * ex + zy * ey + zz * ez)

  const f = 1 / Math.tan((fov * Math.PI) / 360)
  const nf = 1 / (near - far)
  const p0 = f / aspect
  const p5 = f
  const p10 = (far + near) * nf
  const p14 = 2 * far * near * nf

  mvpScratch[0] = p0 * v0; mvpScratch[1] = p5 * v1; mvpScratch[2] = p10 * v2; mvpScratch[3] = -v2
  mvpScratch[4] = p0 * v4; mvpScratch[5] = p5 * v5; mvpScratch[6] = p10 * v6; mvpScratch[7] = -v6
  mvpScratch[8] = p0 * v8; mvpScratch[9] = p5 * v9; mvpScratch[10] = p10 * v10; mvpScratch[11] = -v10
  mvpScratch[12] = p0 * v12; mvpScratch[13] = p5 * v13; mvpScratch[14] = p10 * v14 + p14; mvpScratch[15] = -v14
  return mvpScratch
}

function insetQuad(pts: [number, number][], ratio: number): [number, number][] {
  const cx = (pts[0]![0] + pts[1]![0] + pts[2]![0] + pts[3]![0]) * 0.25
  const cy = (pts[0]![1] + pts[1]![1] + pts[2]![1] + pts[3]![1]) * 0.25
  const k = 1 - ratio
  return pts.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k])
}

function computeSceneVerts(buildings: BuildingFootprint[], zones: LandscapeZone[], trees: TreeClusterPoint[]): number {
  let verts = 0
  for (const b of buildings) {
    verts += 30
    if (b.roofStyle === 'penthouse') verts += 30
    else if (b.roofStyle === 'crown') verts += 60
    else if (b.roofStyle === 'ridge') verts += 18
  }
  for (const z of zones) {
    if (z.polygon.length >= 3) verts += (z.polygon.length - 2) * 3 + z.polygon.length * 6
  }
  // 每棵微缩 3D 树冠：4 棱精致菱冠（下收腰 + 上穹顶 = 8 三角形 = 24 顶点，降 33% 顶点数）
  verts += trees.length * 24
  return verts
}

export function createAmapBuildingLayer(
  AMap: any,
  map: any,
  initialDark = false,
  initialFog = 0,
): AmapBuildingLayerHandle | null {
  if (!AMap?.GLCustomLayer || !map?.customCoords) return null

  const customCoords = map.customCoords
  if (typeof customCoords.setCenter === 'function') {
    customCoords.setCenter(XIAJIN_CENTER)
  }

  const scene = getXiajinScene()
  const { buildings, zones, trees } = scene
  const townIdxMap = new Map<string, number>(towns.map((t, i) => [t.id, i]))

  const flatLngLats: [number, number][] = []
  for (const b of buildings) {
    flatLngLats.push(b.corners[0], b.corners[1], b.corners[2], b.corners[3])
  }
  const worldPts: [number, number][] = customCoords.lngLatsToCoords(flatLngLats)
  if (!worldPts || worldPts.length !== flatLngLats.length) return null

  const treeCentersWorld: [number, number][] = trees.length
    ? (customCoords.lngLatsToCoords(trees.map(t => t.center)) || [])
    : []

  // ── 构建宏观建筑 + 公园水系 + 立体微缩树阵静态 VBO（9 float / 顶点） ──
  const FLOATS_PER_VERT = 9
  const bldData = new Float32Array(computeSceneVerts(buildings, zones, trees) * FLOATS_PER_VERT)
  let ptr = 0

  const pushBldVert = (
    x: number, y: number, z: number,
    nx: number, ny: number, nz: number,
    hRatio: number, kind: number, tIdx: number,
  ) => {
    bldData[ptr++] = x; bldData[ptr++] = y; bldData[ptr++] = z
    bldData[ptr++] = nx; bldData[ptr++] = ny; bldData[ptr++] = nz
    bldData[ptr++] = hRatio; bldData[ptr++] = kind; bldData[ptr++] = tIdx
  }

  const pushBoxGeom = (pts: [number, number][], z0: number, z1: number, kind: number, tIdx: number) => {
    const p0 = pts[0]!; const p1 = pts[1]!; const p2 = pts[2]!; const p3 = pts[3]!
    const area2 =
      (p0[0] * p1[1] - p1[0] * p0[1]) +
      (p1[0] * p2[1] - p2[0] * p1[1]) +
      (p2[0] * p3[1] - p3[0] * p2[1]) +
      (p3[0] * p0[1] - p0[0] * p3[1])
    const sign = area2 >= 0 ? 1 : -1

    pushBldVert(p0[0], p0[1], z1, 0, 0, 1, 1, kind, tIdx)
    pushBldVert(p1[0], p1[1], z1, 0, 0, 1, 1, kind, tIdx)
    pushBldVert(p2[0], p2[1], z1, 0, 0, 1, 1, kind, tIdx)

    pushBldVert(p0[0], p0[1], z1, 0, 0, 1, 1, kind, tIdx)
    pushBldVert(p2[0], p2[1], z1, 0, 0, 1, 1, kind, tIdx)
    pushBldVert(p3[0], p3[1], z1, 0, 0, 1, 1, kind, tIdx)

    for (let e = 0; e < 4; e++) {
      const a = pts[e]!
      const c = pts[(e + 1) % 4]!
      const dx = c[0] - a[0]; const dy = c[1] - a[1]
      const len = Math.hypot(dx, dy) || 1
      const nx = (dy / len) * sign; const ny = (-dx / len) * sign

      pushBldVert(a[0], a[1], z0, nx, ny, 0, 0, kind, tIdx)
      pushBldVert(c[0], c[1], z0, nx, ny, 0, 0, kind, tIdx)
      pushBldVert(c[0], c[1], z1, nx, ny, 0, 1, kind, tIdx)

      pushBldVert(a[0], a[1], z0, nx, ny, 0, 0, kind, tIdx)
      pushBldVert(c[0], c[1], z1, nx, ny, 0, 1, kind, tIdx)
      pushBldVert(a[0], a[1], z1, nx, ny, 0, 1, kind, tIdx)
    }
  }

  const pushGableRidge = (pts: [number, number][], zBase: number, ridgeH: number, kind: number, tIdx: number) => {
    const q = insetQuad(pts, 0.08)
    const p0 = q[0]!; const p1 = q[1]!; const p2 = q[2]!; const p3 = q[3]!
    const d01 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1])
    const d12 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1])
    const a0 = d01 >= d12 ? p0 : p1
    const a1 = d01 >= d12 ? p1 : p2
    const a2 = d01 >= d12 ? p2 : p3
    const a3 = d01 >= d12 ? p3 : p0
    const r0: [number, number] = [(a0[0] + a3[0]) * 0.5, (a0[1] + a3[1]) * 0.5]
    const r1: [number, number] = [(a1[0] + a2[0]) * 0.5, (a1[1] + a2[1]) * 0.5]
    const zTop = zBase + ridgeH

    const dx = a1[0] - a0[0]; const dy = a1[1] - a0[1]
    const len = Math.hypot(dx, dy) || 1
    const sx = dy / len; const sy = -dx / len

    pushBldVert(a0[0], a0[1], zBase, sx * 0.65, sy * 0.65, 0.76, 0.85, kind, tIdx)
    pushBldVert(a1[0], a1[1], zBase, sx * 0.65, sy * 0.65, 0.76, 0.85, kind, tIdx)
    pushBldVert(r1[0], r1[1], zTop, sx * 0.65, sy * 0.65, 0.76, 1.0, kind, tIdx)

    pushBldVert(a0[0], a0[1], zBase, sx * 0.65, sy * 0.65, 0.76, 0.85, kind, tIdx)
    pushBldVert(r1[0], r1[1], zTop, sx * 0.65, sy * 0.65, 0.76, 1.0, kind, tIdx)
    pushBldVert(r0[0], r0[1], zTop, sx * 0.65, sy * 0.65, 0.76, 1.0, kind, tIdx)

    pushBldVert(a2[0], a2[1], zBase, -sx * 0.65, -sy * 0.65, 0.76, 0.85, kind, tIdx)
    pushBldVert(a3[0], a3[1], zBase, -sx * 0.65, -sy * 0.65, 0.76, 0.85, kind, tIdx)
    pushBldVert(r0[0], r0[1], zTop, -sx * 0.65, -sy * 0.65, 0.76, 1.0, kind, tIdx)

    pushBldVert(a2[0], a2[1], zBase, -sx * 0.65, -sy * 0.65, 0.76, 0.85, kind, tIdx)
    pushBldVert(r0[0], r0[1], zTop, -sx * 0.65, -sy * 0.65, 0.76, 1.0, kind, tIdx)
    pushBldVert(r1[0], r1[1], zTop, -sx * 0.65, -sy * 0.65, 0.76, 1.0, kind, tIdx)

    pushBldVert(a3[0], a3[1], zBase, -dx / len, -dy / len, 0, 0.85, kind, tIdx)
    pushBldVert(a0[0], a0[1], zBase, -dx / len, -dy / len, 0, 0.85, kind, tIdx)
    pushBldVert(r0[0], r0[1], zTop, -dx / len, -dy / len, 0, 1.0, kind, tIdx)

    pushBldVert(a1[0], a1[1], zBase, dx / len, dy / len, 0, 0.85, kind, tIdx)
    pushBldVert(a2[0], a2[1], zBase, dx / len, dy / len, 0, 0.85, kind, tIdx)
    pushBldVert(r1[0], r1[1], zTop, dx / len, dy / len, 0, 1.0, kind, tIdx)
  }

  const buildingRanges = new Map<BuildingFootprint, { first: number; count: number }>()
  let focusedBuildingRange: { first: number; count: number } | undefined
  let focusedContextRanges: { first: number; count: number }[] = []
  let lastFocusedBuilding: BuildingFootprint | null = null

  const emitBuilding = (i: number) => {
    const first = ptr / FLOATS_PER_VERT
    const b = buildings[i]!
    const pts: [number, number][] = [
      worldPts[i * 4]!, worldPts[i * 4 + 1]!, worldPts[i * 4 + 2]!, worldPts[i * 4 + 3]!,
    ]
    const z0 = b.baseHeight ?? 0
    const z1 = b.height
    const kind = b.kind
    const tIdx = townIdxMap.get(b.townId) ?? 0
    pushBoxGeom(pts, z0, z1, kind, tIdx)

    if (b.roofStyle === 'penthouse') {
      pushBoxGeom(insetQuad(pts, 0.34), z1, z1 + Math.min(7.5, Math.max(4, (z1 - z0) * 0.13)), kind, tIdx)
    } else if (b.roofStyle === 'crown') {
      pushBoxGeom(insetQuad(pts, 0.24), z1, z1 + 7, kind, tIdx)
      pushBoxGeom(insetQuad(pts, 0.56), z1 + 7, z1 + 15, kind, tIdx)
    } else if (b.roofStyle === 'ridge') {
      pushGableRidge(pts, z1, Math.min(6.5, Math.max(3.2, (z1 - z0) * 0.28)), kind, tIdx)
    }
    buildingRanges.set(b, { first, count: ptr / FLOATS_PER_VERT - first })
  }

  // LOD 分桶 1（核心优先）：地标/公建/经开/高楼 + 公园水系 + 主树阵（缩放拖拽时流畅 60fps 渲染）
  const detailIndices: number[] = []
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!
    if (b.kind !== 0 || b.height >= 26) emitBuilding(i)
    else detailIndices.push(i)
  }

  // 追加公园绿地台基与青瓷水系（惠津湖等）
  for (const z of zones) {
    if (z.polygon.length < 3) continue
    const polyWorld: [number, number][] = customCoords.lngLatsToCoords(z.polygon) || []
    if (polyWorld.length < 3) continue
    const zKind = z.kind === 'water' ? 6 : 5
    const zTop = Math.max(0.8, z.elevation || 1.2)
    const p0 = polyWorld[0]!
    for (let i = 1; i < polyWorld.length - 1; i++) {
      const p1 = polyWorld[i]!
      const p2 = polyWorld[i + 1]!
      pushBldVert(p0[0], p0[1], zTop, 0, 0, 1, 1, zKind, -1)
      pushBldVert(p1[0], p1[1], zTop, 0, 0, 1, 1, zKind, -1)
      pushBldVert(p2[0], p2[1], zTop, 0, 0, 1, 1, zKind, -1)
    }
    for (let i = 0; i < polyWorld.length; i++) {
      const a = polyWorld[i]!
      const b = polyWorld[(i + 1) % polyWorld.length]!
      pushBldVert(a[0], a[1], 0, 0, 0, 0.5, 0, zKind, -1)
      pushBldVert(b[0], b[1], 0, 0, 0, 0.5, 0, zKind, -1)
      pushBldVert(b[0], b[1], zTop, 0, 0, 0.7, 1, zKind, -1)
      pushBldVert(a[0], a[1], 0, 0, 0, 0.5, 0, zKind, -1)
      pushBldVert(b[0], b[1], zTop, 0, 0, 0.7, 1, zKind, -1)
      pushBldVert(a[0], a[1], zTop, 0, 0, 0.7, 1, zKind, -1)
    }
  }

  // 追加全县三色立体微缩树阵（4 棱菱冠：松烟 7 / 灰豆苔绿 8 / 秋韵银杏 9）
  const TREE_C = [1, 0, -1, 0]
  const TREE_S = [0, 1, 0, -1]
  for (let ti = 0; ti < trees.length; ti++) {
    const t = trees[ti]!
    const center = treeCentersWorld[ti]
    if (!center) continue
    const [cx, cy] = center
    const rad = Math.max(22, t.radius * 2.15)
    const zBase = 2.0
    const zMid = Math.max(8, t.height * 0.75)
    const zTop = Math.max(13, t.height * 1.42)
    const hash = (ti * 2654435761) >>> 0
    const tKind = (hash % 100) < 12 ? 9 : (hash % 2 === 0 ? 7 : 8)
    for (let s = 0; s < 4; s++) {
      const s2 = (s + 1) % 4
      const c0 = TREE_C[s]!; const s0 = TREE_S[s]!
      const c1 = TREE_C[s2]!; const s1 = TREE_S[s2]!
      const mx = (c0 + c1) * 0.707; const my = (s0 + s1) * 0.707
      pushBldVert(cx + c0 * rad * 0.35, cy + s0 * rad * 0.35, zBase, mx * 0.8, my * 0.8, -0.25, 0.15, tKind, -1)
      pushBldVert(cx + c1 * rad * 0.35, cy + s1 * rad * 0.35, zBase, mx * 0.8, my * 0.8, -0.25, 0.15, tKind, -1)
      pushBldVert(cx + c1 * rad, cy + s1 * rad, zMid, mx * 0.9, my * 0.9, 0.25, 0.65, tKind, -1)

      pushBldVert(cx + c0 * rad * 0.35, cy + s0 * rad * 0.35, zBase, mx * 0.8, my * 0.8, -0.25, 0.15, tKind, -1)
      pushBldVert(cx + c1 * rad, cy + s1 * rad, zMid, mx * 0.9, my * 0.9, 0.25, 0.65, tKind, -1)
      pushBldVert(cx + c0 * rad, cy + s0 * rad, zMid, mx * 0.9, my * 0.9, 0.25, 0.65, tKind, -1)

      pushBldVert(cx + c0 * rad, cy + s0 * rad, zMid, mx * 0.65, my * 0.65, 0.72, 0.65, tKind, -1)
      pushBldVert(cx + c1 * rad, cy + s1 * rad, zMid, mx * 0.65, my * 0.65, 0.72, 0.65, tKind, -1)
      pushBldVert(cx, cy, zTop, 0, 0, 1, 1.0, tKind, -1)
    }
  }
  const coreEndVerts = ptr / FLOATS_PER_VERT

  // LOD 分桶 2（静置补全）：外围低层村居排屋（缩放/拖拽停止后立即全量呈现）
  for (const idx of detailIndices) emitBuilding(idx)
  const totalBldVerts = ptr / FLOATS_PER_VERT

  // ── 预转换夏津县界外轮廓与县纪委主楼世界坐标（供 3D 光幕围栏与 3D 流光飞线复用） ──
  const borderWorldPts: [number, number][] = customCoords.lngLatsToCoords(countyOutlineLngLat) || []
  const hqWorld: [number, number] = (customCoords.lngLatsToCoords([XIAJIN_HQ_LNGLAT])?.[0]) || [0, 0]

  // ── FX 动态几何构建器（10 float / 顶点：pos3 + rgba4 + fx3） ──
  const FX_FLOATS = 10
  let fxBeacons: RiskBeaconInput[] = []
  let fxArcs: ArcTargetInput[] = []
  let fxOpts = { wall: true, pillars: true, arcs: true }
  let fxVertCount = 0
  let fxDirty = true
  let fxData = new Float32Array(0)

  const rebuildFxGeometry = (dark: boolean) => {
    const verts: number[] = []
    const pushFx = (
      x: number, y: number, z: number,
      r: number, g: number, b: number, a: number,
      t: number, fxType: number, phase: number,
    ) => {
      verts.push(x, y, z, r, g, b, a, t, fxType, phase)
    }

    // 1. 夏津县界低矮金属浮雕界边（fxType = 0，克制实体沙盘包边质感）
    if (fxOpts.wall && borderWorldPts.length > 2) {
      const wallH = 54
      const [wr, wg, wb, wa] = dark
        ? [0.42, 0.78, 0.88, 0.34] // 深色大屏：淡青鎏金细浮雕边
        : [0.74, 0.22, 0.25, 0.24] // 宣瓷浅色：朱砂鎏金极低饱和细边
      const n = borderWorldPts.length
      for (let i = 0; i < n; i++) {
        const a = borderWorldPts[i]!
        const b = borderWorldPts[(i + 1) % n]!
        const ph = i / n
        pushFx(a[0], a[1], 0, wr, wg, wb, wa, 0, 0, ph)
        pushFx(b[0], b[1], 0, wr, wg, wb, wa, 0, 0, ph)
        pushFx(b[0], b[1], wallH, wr, wg, wb, wa, 1, 0, ph)

        pushFx(a[0], a[1], 0, wr, wg, wb, wa, 0, 0, ph)
        pushFx(b[0], b[1], wallH, wr, wg, wb, wa, 1, 0, ph)
        pushFx(a[0], a[1], wallH, wr, wg, wb, wa, 1, 0, ph)
      }
    }

    // 2. 地面细纹脉冲扩散波纹环（fxType = 2，去掉刺眼垂直大光柱）
    if (fxOpts.pillars && fxBeacons.length) {
      const bWorld: [number, number][] = customCoords.lngLatsToCoords(fxBeacons.map(b => b.lngLat)) || []
      const RING_SEG = 24

      for (let bi = 0; bi < fxBeacons.length; bi++) {
        const bk = fxBeacons[bi]!
        const wp = bWorld[bi]
        if (!wp) continue
        const [cx, cy] = wp
        const focused = !!bk.focused
        if (!focused && bk.level !== 'high') continue
        const [r, g, b, a] = bk.level === 'done'
          ? [0.16, 0.62, 0.44, focused ? 0.65 : 0.42]
          : bk.level === 'high'
            ? (dark ? [0.92, 0.34, 0.36, focused ? 0.72 : 0.48] : [0.76, 0.16, 0.20, focused ? 0.66 : 0.42])
            : [0.84, 0.56, 0.20, focused ? 0.66 : 0.40]

        const ph = (bi * 0.73) % 6.28
        const ringR = focused ? 170 : 280
        for (let s = 0; s < RING_SEG; s++) {
          const a0 = (s / RING_SEG) * Math.PI * 2
          const a1 = ((s + 1) / RING_SEG) * Math.PI * 2
          pushFx(cx, cy, 3, r, g, b, a, 0, 2, ph)
          pushFx(cx + Math.cos(a0) * ringR, cy + Math.sin(a0) * ringR, 3, r, g, b, a, 1, 2, ph)
          pushFx(cx + Math.cos(a1) * ringR, cy + Math.sin(a1) * ringR, 3, r, g, b, a, 1, 2, ph)
        }
      }
    }

    // 3. 纤细赤金督办弧线（fxType = 3，克制纤巧，不遮挡建筑与地名）
    if (fxOpts.arcs && fxArcs.length) {
      const aWorld: [number, number][] = customCoords.lngLatsToCoords(fxArcs.map(a => a.lngLat)) || []
      const SEG = 26
      for (let ai = 0; ai < fxArcs.length; ai++) {
        const target = fxArcs[ai]!
        const dst = aWorld[ai]
        if (!dst) continue
        const dx = dst[0] - hqWorld[0]
        const dy = dst[1] - hqWorld[1]
        const dist = Math.hypot(dx, dy)
        if (dist < 60) continue

        const px = -dy / dist
        const py = dx / dist
        const ribbonW = target.level === 'focus' ? 20 : Math.max(12, Math.min(28, dist * 0.0018))
        const peakZ = Math.max(140, Math.min(920, dist * 0.088))
        const [r, g, b, a] = target.level === 'focus'
          ? [0.88, 0.30, 0.26, 0.88]
          : dark
            ? [0.93, 0.79, 0.50, 0.82]
            : [0.78, 0.50, 0.16, 0.78]
        const ph = (ai * 0.29) % 1

        for (let s = 0; s < SEG; s++) {
          const t0 = s / SEG
          const t1 = (s + 1) / SEG
          const x0 = hqWorld[0] + dx * t0; const y0 = hqWorld[1] + dy * t0
          const z0 = 32 + 4 * t0 * (1 - t0) * peakZ
          const x1 = hqWorld[0] + dx * t1; const y1 = hqWorld[1] + dy * t1
          const z1 = 32 + 4 * t1 * (1 - t1) * peakZ

          // 水平展开带
          pushFx(x0 - px * ribbonW, y0 - py * ribbonW, z0, r, g, b, a, t0, 3, ph)
          pushFx(x0 + px * ribbonW, y0 + py * ribbonW, z0, r, g, b, a, t0, 3, ph)
          pushFx(x1 + px * ribbonW, y1 + py * ribbonW, z1, r, g, b, a, t1, 3, ph)

          pushFx(x0 - px * ribbonW, y0 - py * ribbonW, z0, r, g, b, a, t0, 3, ph)
          pushFx(x1 + px * ribbonW, y1 + py * ribbonW, z1, r, g, b, a, t1, 3, ph)
          pushFx(x1 - px * ribbonW, y1 - py * ribbonW, z1, r, g, b, a, t1, 3, ph)

          // 垂直交叉带（低仰角俯冲视角下一样立体饱满）
          const vh = ribbonW * 0.72
          pushFx(x0, y0, Math.max(2, z0 - vh), r, g, b, a * 0.85, t0, 3, ph)
          pushFx(x0, y0, z0 + vh, r, g, b, a * 0.85, t0, 3, ph)
          pushFx(x1, y1, z1 + vh, r, g, b, a * 0.85, t1, 3, ph)

          pushFx(x0, y0, Math.max(2, z0 - vh), r, g, b, a * 0.85, t0, 3, ph)
          pushFx(x1, y1, z1 + vh, r, g, b, a * 0.85, t1, 3, ph)
          pushFx(x1, y1, Math.max(2, z1 - vh), r, g, b, a * 0.85, t1, 3, ph)
        }
      }
    }

    fxData = new Float32Array(verts)
    fxVertCount = verts.length / FX_FLOATS
    fxDirty = true
  }

  let isDark = initialDark
  let fogAmount = initialFog
  let visible = true
  const townStates = new Float32Array(15)
  let hasSelection = 0

  let glRef: any = null
  let bldProg: WebGLProgram | null = null
  let fxProg: WebGLProgram | null = null
  let bldVbo: WebGLBuffer | null = null
  let fxVbo: WebGLBuffer | null = null
  let bldVao: any = null
  let fxVao: any = null
  let vaoExt: any = null

  let uMVP: WebGLUniformLocation | null = null
  let uHeightScale: WebGLUniformLocation | null = null
  let uDarkLoc: WebGLUniformLocation | null = null
  let uFogAmountLoc: WebGLUniformLocation | null = null
  let uOpacityLoc: WebGLUniformLocation | null = null
  let uTownStateLoc: WebGLUniformLocation | null = null
  let uHasSelLoc: WebGLUniformLocation | null = null
  let uFocusedBuildingLoc: WebGLUniformLocation | null = null

  let fxMVP: WebGLUniformLocation | null = null
  let fxZScaleLoc: WebGLUniformLocation | null = null
  let fxTimeLoc: WebGLUniformLocation | null = null
  let fxDarkLoc: WebGLUniformLocation | null = null

  let animRaf = 0
  let paused = false
  let interacting = false
  let destroyed = false
  const hasAnimatedFx = () =>
    (fxOpts.arcs && fxArcs.length > 0) ||
    (fxOpts.pillars && fxBeacons.some(b => b.focused || b.level === 'high'))
  const stopAnimLoop = () => { if (animRaf) window.cancelAnimationFrame(animRaf); animRaf = 0 }
  const syncAnimLoop = () => {
    if (!paused && !destroyed && !document.hidden && !interacting && hasAnimatedFx()) {
      if (!animRaf) animRaf = window.requestAnimationFrame(animLoop)
    } else {
      stopAnimLoop()
    }
  }
  function pause() { paused = true; stopAnimLoop() }
  function resume() { paused = false; syncAnimLoop() }
  function setInteracting(active: boolean) {
    if (interacting === active) return
    interacting = active
    syncAnimLoop()
    if (!active) refresh()
  }
  function visibility() { syncAnimLoop() }
  document.addEventListener('visibilitychange', visibility)
  let lastAnimPush = 0
  const startTime = performance.now()

  const bindVao = (v: any) => {
    if (!glRef) return
    if (typeof glRef.bindVertexArray === 'function') glRef.bindVertexArray(v)
    else if (vaoExt) vaoExt.bindVertexArrayOES(v)
  }

  const refresh = () => {
    try { map.render?.() } catch { /* noop */ }
  }

  // 仅当开启督办细弧/预警波纹且未在缩放拖拽时按需 20fps 驱动动画，平时 0 空闲重绘开销
  const animLoop = (ts: number) => {
    if (paused || destroyed || document.hidden || interacting || !hasAnimatedFx()) { animRaf = 0; return }
    animRaf = window.requestAnimationFrame(animLoop)
    if (ts - lastAnimPush >= 50) {
      lastAnimPush = ts
      refresh()
    }
  }

  const layer = new AMap.GLCustomLayer({
    zIndex: 27,
    visible: true,
    init: (gl: any) => {
      try {
        glRef = gl
        bldProg = createProgram(gl, BLD_VERT_SRC, BLD_FRAG_SRC)
        fxProg = createProgram(gl, FX_VERT_SRC, FX_FRAG_SRC)
        if (!bldProg) return

        uMVP = gl.getUniformLocation(bldProg, 'uMVP')
        uHeightScale = gl.getUniformLocation(bldProg, 'uHeightScale')
        uDarkLoc = gl.getUniformLocation(bldProg, 'uDark')
        uFogAmountLoc = gl.getUniformLocation(bldProg, 'uFogAmount')
        uOpacityLoc = gl.getUniformLocation(bldProg, 'uOpacity')
        uTownStateLoc = gl.getUniformLocation(bldProg, 'uTownState')
        uHasSelLoc = gl.getUniformLocation(bldProg, 'uHasSelection')
        uFocusedBuildingLoc = gl.getUniformLocation(bldProg, 'uFocusedBuilding')

        if (fxProg) {
          fxMVP = gl.getUniformLocation(fxProg, 'uMVP')
          fxZScaleLoc = gl.getUniformLocation(fxProg, 'uFxZScale')
          fxTimeLoc = gl.getUniformLocation(fxProg, 'uTime')
          fxDarkLoc = gl.getUniformLocation(fxProg, 'uDark')
        }

        const isWebGL2 = typeof gl.createVertexArray === 'function'
        if (!isWebGL2) vaoExt = gl.getExtension('OES_vertex_array_object')
        const prevVao = isWebGL2
          ? gl.getParameter(gl.VERTEX_ARRAY_BINDING)
          : vaoExt
            ? gl.getParameter(vaoExt.VERTEX_ARRAY_BINDING_OES)
            : null
        const prevBuf = gl.getParameter(gl.ARRAY_BUFFER_BINDING)

        // 宏观建筑 VAO/VBO
        bldVbo = gl.createBuffer()
        gl.bindBuffer(gl.ARRAY_BUFFER, bldVbo)
        gl.bufferData(gl.ARRAY_BUFFER, bldData.subarray(0, ptr), gl.STATIC_DRAW)

        const bStride = FLOATS_PER_VERT * 4
        bldVao = isWebGL2 ? gl.createVertexArray() : vaoExt ? vaoExt.createVertexArrayOES() : null
        if (bldVao) bindVao(bldVao)
        gl.bindBuffer(gl.ARRAY_BUFFER, bldVbo)
        const aPos = gl.getAttribLocation(bldProg, 'aPos')
        const aNorm = gl.getAttribLocation(bldProg, 'aNorm')
        const aMeta = gl.getAttribLocation(bldProg, 'aMeta')
        if (aPos >= 0) { gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, bStride, 0) }
        if (aNorm >= 0) { gl.enableVertexAttribArray(aNorm); gl.vertexAttribPointer(aNorm, 3, gl.FLOAT, false, bStride, 12) }
        if (aMeta >= 0) { gl.enableVertexAttribArray(aMeta); gl.vertexAttribPointer(aMeta, 3, gl.FLOAT, false, bStride, 24) }

        // 3D 特效 VAO/VBO
        if (fxProg) {
          fxVbo = gl.createBuffer()
          const fStride = FX_FLOATS * 4
          fxVao = isWebGL2 ? gl.createVertexArray() : vaoExt ? vaoExt.createVertexArrayOES() : null
          if (fxVao) bindVao(fxVao)
          gl.bindBuffer(gl.ARRAY_BUFFER, fxVbo)
          const fPos = gl.getAttribLocation(fxProg, 'aPos')
          const fCol = gl.getAttribLocation(fxProg, 'aColor')
          const fFx = gl.getAttribLocation(fxProg, 'aFx')
          if (fPos >= 0) { gl.enableVertexAttribArray(fPos); gl.vertexAttribPointer(fPos, 3, gl.FLOAT, false, fStride, 0) }
          if (fCol >= 0) { gl.enableVertexAttribArray(fCol); gl.vertexAttribPointer(fCol, 4, gl.FLOAT, false, fStride, 12) }
          if (fFx >= 0) { gl.enableVertexAttribArray(fFx); gl.vertexAttribPointer(fFx, 3, gl.FLOAT, false, fStride, 28) }
        }

        if (bldVao || fxVao) bindVao(prevVao)
        gl.bindBuffer(gl.ARRAY_BUFFER, prevBuf)

        rebuildFxGeometry(isDark)
        resume()
      } catch { /* 静默降级 */ }
    },
    render: (glArg?: any) => {
      const gl = glArg || glRef
      if (!gl || !bldProg || !bldVbo) return
      try {
        const mvp = customCoords.getMVPMatrix?.() || buildMvpFromCamera(customCoords.getCameraParams?.(), gl)
        if (!mvp) return

        const zoom = Number(map.getZoom?.() || 11)
        const pitch = Number(map.getPitch?.() || 0)

        // ── 关键：缩放至街区级（zoom 14.5 → 15.1）提前平滑淡出宏观白模，与高德原生 1:1 建筑零重叠 ──
        const macroFade = zoom <= 14.5 ? 1.0 : zoom >= 15.1 ? 0.0 : 1.0 - (zoom - 14.5) / 0.60
        const drawMacroBuildings = visible && macroFade > 0.02
        const drawFocusedBuilding = visible && focusedBuildingRange && zoom >= 14.5
        const drawFx = fxProg && fxVbo && fxVertCount > 0
        if (!drawMacroBuildings && !drawFx && !drawFocusedBuilding) return

        const isWebGL2 = typeof gl.bindVertexArray === 'function'
        const prevProg = gl.getParameter(gl.CURRENT_PROGRAM)
        const prevVao = isWebGL2
          ? gl.getParameter(gl.VERTEX_ARRAY_BINDING)
          : vaoExt
            ? gl.getParameter(vaoExt.VERTEX_ARRAY_BINDING_OES)
            : null
        const prevBuf = gl.getParameter(gl.ARRAY_BUFFER_BINDING)
        const prevDepth = gl.isEnabled(gl.DEPTH_TEST)
        const prevBlend = gl.isEnabled(gl.BLEND)
        const prevCull = gl.isEnabled(gl.CULL_FACE)
        const prevDepthMask = gl.getParameter(gl.DEPTH_WRITEMASK)
        const prevDepthFunc = gl.getParameter(gl.DEPTH_FUNC)
        const prevBlendSrcRgb = gl.getParameter(gl.BLEND_SRC_RGB)
        const prevBlendDstRgb = gl.getParameter(gl.BLEND_DST_RGB)
        const prevBlendSrcAlpha = gl.getParameter(gl.BLEND_SRC_ALPHA)
        const prevBlendDstAlpha = gl.getParameter(gl.BLEND_DST_ALPHA)

        gl.enable(gl.DEPTH_TEST)
        gl.depthFunc(gl.LEQUAL)
        gl.enable(gl.BLEND)
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
        gl.disable(gl.CULL_FACE)

        // ── Pass 1：宏观建筑白模（zoom < 15.55） ──
        if (drawMacroBuildings || drawFocusedBuilding) {
          const baseScale = Math.max(1.3, Math.min(15.0, 13.0 * Math.pow(2, (11.0 - zoom) * 0.74)))
          const heightScale = pitch < 4 ? 0.25 : baseScale

          gl.useProgram(bldProg)
          if (bldVao) {
            bindVao(bldVao)
          } else {
            gl.bindBuffer(gl.ARRAY_BUFFER, bldVbo)
            const bStride = FLOATS_PER_VERT * 4
            const aPos = gl.getAttribLocation(bldProg, 'aPos')
            const aNorm = gl.getAttribLocation(bldProg, 'aNorm')
            const aMeta = gl.getAttribLocation(bldProg, 'aMeta')
            if (aPos >= 0) { gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, bStride, 0) }
            if (aNorm >= 0) { gl.enableVertexAttribArray(aNorm); gl.vertexAttribPointer(aNorm, 3, gl.FLOAT, false, bStride, 12) }
            if (aMeta >= 0) { gl.enableVertexAttribArray(aMeta); gl.vertexAttribPointer(aMeta, 3, gl.FLOAT, false, bStride, 24) }
          }

          gl.uniformMatrix4fv(uMVP, false, mvp)
          gl.uniform1f(uHeightScale, heightScale)
          gl.uniform1f(uDarkLoc, isDark ? 1 : 0)
          gl.uniform1f(uFogAmountLoc, fogAmount)
          gl.uniform1f(uOpacityLoc, 0.96 * macroFade)
          gl.uniform1fv(uTownStateLoc, townStates)
          gl.uniform1f(uHasSelLoc, hasSelection)
          gl.uniform1f(uFocusedBuildingLoc, 0)

          gl.depthMask(true)
          if (drawMacroBuildings) {
            // 缩放/拖拽交互中或极远全景仅绘制核心楼宇 + 水系 + 树阵，停止交互后立即补齐全部村居细节
            const drawCount = (interacting || zoom < 10.4) ? coreEndVerts : totalBldVerts
            gl.drawArrays(gl.TRIANGLES, 0, drawCount)
          }
          // 近景保留选中楼栋的完整屋顶及立面，不随宏观白模淡出。
          if (drawFocusedBuilding && focusedBuildingRange) {
            gl.uniform1f(uHeightScale, 1)
            if (!drawMacroBuildings) {
              gl.uniform1f(uOpacityLoc, .9)
              for (const range of focusedContextRanges) gl.drawArrays(gl.TRIANGLES, range.first, range.count)
            }
            gl.uniform1f(uOpacityLoc, 1)
            gl.uniform1f(uFocusedBuildingLoc, 1)
            gl.drawArrays(gl.TRIANGLES, focusedBuildingRange.first, focusedBuildingRange.count)
          }
        }

        // ── Pass 2：3D 发光县界光幕、3D 垂直风险光柱、脉冲波纹环与 3D 动态流光飞线 ──
        if (drawFx && fxProg && fxVbo) {
          if (fxDirty) {
            gl.bindBuffer(gl.ARRAY_BUFFER, fxVbo)
            gl.bufferData(gl.ARRAY_BUFFER, fxData, gl.DYNAMIC_DRAW)
            fxDirty = false
          }

          // 3D 特效高度随缩放自适应，既保证县域全景气势磅礴，近景街区也不挡视线
          const fxZScale = pitch < 4 ? 0.12 : Math.max(0.35, Math.min(3.4, 2.5 * Math.pow(2, (11.2 - zoom) * 0.42)))
          const elapsed = (performance.now() - startTime) * 0.001

          gl.useProgram(fxProg)
          if (fxVao) {
            bindVao(fxVao)
          } else {
            gl.bindBuffer(gl.ARRAY_BUFFER, fxVbo)
            const fStride = FX_FLOATS * 4
            const fPos = gl.getAttribLocation(fxProg, 'aPos')
            const fCol = gl.getAttribLocation(fxProg, 'aColor')
            const fFx = gl.getAttribLocation(fxProg, 'aFx')
            if (fPos >= 0) { gl.enableVertexAttribArray(fPos); gl.vertexAttribPointer(fPos, 3, gl.FLOAT, false, fStride, 0) }
            if (fCol >= 0) { gl.enableVertexAttribArray(fCol); gl.vertexAttribPointer(fCol, 4, gl.FLOAT, false, fStride, 12) }
            if (fFx >= 0) { gl.enableVertexAttribArray(fFx); gl.vertexAttribPointer(fFx, 3, gl.FLOAT, false, fStride, 28) }
          }

          gl.uniformMatrix4fv(fxMVP, false, mvp)
          gl.uniform1f(fxZScaleLoc, fxZScale)
          gl.uniform1f(fxTimeLoc, elapsed)
          gl.uniform1f(fxDarkLoc, isDark ? 1 : 0)

          gl.depthMask(false)
          gl.drawArrays(gl.TRIANGLES, 0, fxVertCount)
        }

        if (bldVao || fxVao) bindVao(prevVao)
        gl.bindBuffer(gl.ARRAY_BUFFER, prevBuf)
        gl.useProgram(prevProg)
        gl.depthMask(prevDepthMask)
        gl.depthFunc(prevDepthFunc)
        gl.blendFuncSeparate(prevBlendSrcRgb, prevBlendDstRgb, prevBlendSrcAlpha, prevBlendDstAlpha)
        if (!prevDepth) gl.disable(gl.DEPTH_TEST)
        if (!prevBlend) gl.disable(gl.BLEND)
        if (prevCull) gl.enable(gl.CULL_FACE)
      } catch { /* 忽略单帧渲染异常 */ }
    },
  })

  const updateTownStatesOnly = (selectedId: string, highIds: Set<string>) => {
    hasSelection = selectedId ? 1 : 0
    for (let i = 0; i < 15; i++) {
      const id = towns[i]?.id || ''
      if (id && id === selectedId) townStates[i] = 2
      else if (id && highIds.has(id)) townStates[i] = 1
      else townStates[i] = 0
    }
  }

  return {
    pause, resume, setInteracting,
    layer,
    setFocusedBuilding(building: BuildingFootprint | null) {
      if (building === lastFocusedBuilding) return
      lastFocusedBuilding = building
      focusedBuildingRange = building ? buildingRanges.get(building) : undefined
      focusedContextRanges = building ? buildings.filter(b => b !== building && b.townId === building.townId && Math.hypot((b.center[0] - building.center[0]) * .8, b.center[1] - building.center[1]) * 111320 < 600).map(b => buildingRanges.get(b)!).filter(Boolean) : []
      refresh()
    },
    setAppearance(dark: boolean, fog = 0) {
      const darkChanged = isDark !== dark
      isDark = dark
      fogAmount = fog
      if (darkChanged) rebuildFxGeometry(dark)
      refresh()
    },
    setVisible(v: boolean) {
      visible = v
      refresh()
    },
    setFxOptions(opts: { wall?: boolean; pillars?: boolean; arcs?: boolean }) {
      fxOpts = { ...fxOpts, ...opts }
      rebuildFxGeometry(isDark)
      syncAnimLoop()
      refresh()
    },
    setDynamicFx(beacons: RiskBeaconInput[], arcs: ArcTargetInput[]) {
      fxBeacons = beacons
      fxArcs = arcs
      rebuildFxGeometry(isDark)
      syncAnimLoop()
      refresh()
    },
    setTownStates(selectedId: string, highIds: Set<string>) {
      updateTownStatesOnly(selectedId, highIds)
      refresh()
    },
    sync(dark: boolean, fog: number, selectedId: string, highIds: Set<string>, v: boolean) {
      const darkChanged = isDark !== dark
      isDark = dark
      fogAmount = fog
      visible = v
      updateTownStatesOnly(selectedId, highIds)
      if (darkChanged) rebuildFxGeometry(dark)
      refresh()
    },
    destroy() {
      destroyed = true
      document.removeEventListener('visibilitychange', visibility)
      if (animRaf) window.cancelAnimationFrame(animRaf)
      try {
        if (glRef) {
          if (bldVbo) glRef.deleteBuffer(bldVbo)
          if (fxVbo) glRef.deleteBuffer(fxVbo)
          if (bldProg) glRef.deleteProgram(bldProg)
          if (fxProg) glRef.deleteProgram(fxProg)
          if (bldVao) {
            if (typeof glRef.deleteVertexArray === 'function') glRef.deleteVertexArray(bldVao)
            else if (vaoExt) vaoExt.deleteVertexArrayOES(bldVao)
          }
          if (fxVao) {
            if (typeof glRef.deleteVertexArray === 'function') glRef.deleteVertexArray(fxVao)
            else if (vaoExt) vaoExt.deleteVertexArrayOES(fxVao)
          }
        }
      } catch { /* noop */ }
      bldProg = null; fxProg = null; bldVbo = null; fxVbo = null; bldVao = null; fxVao = null; glRef = null
    },
  }
}
