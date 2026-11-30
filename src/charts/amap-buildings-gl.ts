/**
 * 高德 JS API 2.0 免费原生 WebGL 全域三维楼宇与微缩景观建模渲染器（基于 AMap.GLCustomLayer）。
 * - 零第三方 3D 库依赖、零高德付费接口调用；
 * - 单次静态 VBO 批量合批绘制：
 *   1) 立体公园绿地台基（matKind=5）与湖泊水系表面（matKind=6）；
 *   2) 复合三维楼宇建筑（matKind=0..4）：支持裙房+塔楼分层叠加、高层退台机房（penthouse）、
 *      工业厂房双坡采光屋脊（ridge）、政务地标礼仪冠顶（crown）以及立面层间腰线细节；
 *   3) 低多边形六棱微缩树冠阵（matKind=7），复刻长河街道沙盘的立体绿化层次；
 * - 保持恒定干净的建筑模型质感（浅色宣瓷白模 / 暗夜星曜蓝钢），无动态太阳光照与地面投影。
 */
import { towns } from '@/mock/geo'
import { XIAJIN_CENTER } from '@/mock/xiajin-map'
import { getXiajinScene, type BuildingFootprint } from '@/mock/xiajin-buildings'

const VERT_SRC = `
  precision highp float;
  attribute vec3 aPos;
  attribute vec3 aNorm;
  attribute vec3 aMeta; // x: heightRatio(0..1), y: matKind(0..7), z: townIndex(0..14)

  uniform mat4 uMVP;
  uniform float uHeightScale;

  varying vec3 vNorm;
  varying vec3 vMeta;
  varying float vWorldZ;
  varying vec2 vWorldXY;

  void main() {
    float matKind = aMeta.y;
    float scale = uHeightScale;
    // 公园/水系台基保持紧贴地面微抬，不随远景夸张拉高；树阵适度随缩放舒展
    if (matKind > 4.5 && matKind < 6.5) {
      scale = min(uHeightScale, 1.35);
    } else if (matKind >= 6.5) {
      scale = clamp(uHeightScale * 0.58, 1.0, 4.6);
    }
    float z = aPos.z * scale;
    vNorm = aNorm;
    vMeta = aMeta;
    vWorldZ = aPos.z;
    vWorldXY = aPos.xy;
    gl_Position = uMVP * vec4(aPos.x, aPos.y, z, 1.0);
  }
`

const FRAG_SRC = `
  precision highp float;
  varying vec3 vNorm;
  varying vec3 vMeta;
  varying float vWorldZ;
  varying vec2 vWorldXY;

  uniform float uDark;          // 0: 浅色白模, 1: 暗夜深色
  uniform float uFogAmount;     // 0..0.6 天气雾效柔化
  uniform float uOpacity;
  uniform float uTownState[15]; // 0: normal, 1: high-risk, 2: selected
  uniform float uHasSelection;

  float getTownState(int idx) {
    for (int i = 0; i < 15; i++) {
      if (i == idx) return uTownState[i];
    }
    return 0.0;
  }

  void main() {
    float hRatio = vMeta.x;
    int kind = int(vMeta.y + 0.5);
    int tIdx = int(vMeta.z + 0.5);
    bool isDark = uDark > 0.5;
    vec3 norm = normalize(vNorm);

    // ── 景观台基与微缩树阵（不参与镇街选中变暗，始终保持环境完整） ──
    if (kind == 5) {
      // 公园/湿地绿地台基（参考长河沙盘柔和雅致灰绿）
      vec3 parkCol = isDark ? vec3(0.08, 0.21, 0.20) : vec3(0.79, 0.87, 0.78);
      if (norm.z < 0.5) parkCol *= 0.84;
      gl_FragColor = vec4(parkCol, isDark ? 0.78 : 0.84);
      return;
    }
    if (kind == 6) {
      // 惠津湖/九龙口湿地/龙湖立体水系（青碧明净水色）
      vec3 waterCol = isDark ? vec3(0.06, 0.22, 0.36) : vec3(0.67, 0.85, 0.89);
      float ripple = 0.96 + 0.04 * sin((vWorldXY.x + vWorldXY.y) * 0.018);
      gl_FragColor = vec4(waterCol * ripple, isDark ? 0.88 : 0.90);
      return;
    }
    if (kind == 7) {
      // 六棱低多边形微缩树冠（柔和苍翠白模树）
      float facet = clamp(0.55 + 0.28 * norm.x - 0.16 * norm.y + 0.22 * norm.z, 0.0, 1.0);
      vec3 treeLo = isDark ? vec3(0.07, 0.24, 0.22) : vec3(0.54, 0.71, 0.56);
      vec3 treeHi = isDark ? vec3(0.14, 0.42, 0.36) : vec3(0.70, 0.83, 0.68);
      vec3 col = mix(treeLo, treeHi, facet) * mix(0.84, 1.0, hRatio);
      gl_FragColor = vec4(col, isDark ? 0.90 : 0.92);
      return;
    }

    // ── 建筑体块（0 住宅 · 1 商业高层 · 2 经开区厂房/科创 · 3 县纪委朱砂金 · 4 政务/学校公建） ──
    float tState = getTownState(tIdx);
    bool isRoof = norm.z > 0.65;
    bool isSlope = norm.z > 0.15 && norm.z <= 0.65;

    float sideTone = 0.52 + 0.25 * norm.x - 0.18 * norm.y;
    float ao = mix(0.78, 1.0, clamp(hRatio, 0.0, 1.0));

    vec3 roofCol;
    vec3 wallA;
    vec3 wallB;

    if (isDark) {
      roofCol = vec3(0.20, 0.31, 0.48);
      wallA = vec3(0.15, 0.25, 0.41);
      wallB = vec3(0.08, 0.14, 0.25);
      if (kind == 1) {
        roofCol = vec3(0.32, 0.46, 0.66);
        wallA = vec3(0.23, 0.36, 0.56);
      } else if (kind == 2) {
        roofCol = vec3(0.15, 0.43, 0.44);
        wallA = vec3(0.11, 0.33, 0.36);
        wallB = vec3(0.06, 0.18, 0.23);
      } else if (kind == 3) {
        roofCol = vec3(0.85, 0.25, 0.26);
        wallA = vec3(0.62, 0.21, 0.23);
        wallB = vec3(0.35, 0.11, 0.14);
      } else if (kind == 4) {
        roofCol = vec3(0.28, 0.38, 0.56);
        wallA = vec3(0.20, 0.30, 0.46);
        wallB = vec3(0.11, 0.17, 0.29);
      }
    } else {
      // 浅色宣瓷暖象牙白模，层次分明
      roofCol = vec3(0.99, 0.98, 0.95);
      wallA = vec3(0.91, 0.87, 0.81);
      wallB = vec3(0.76, 0.72, 0.66);
      if (kind == 1) {
        roofCol = vec3(0.99, 0.96, 0.89);
        wallA = vec3(0.92, 0.86, 0.77);
        wallB = vec3(0.75, 0.69, 0.61);
      } else if (kind == 2) {
        roofCol = vec3(0.89, 0.96, 0.94);
        wallA = vec3(0.78, 0.89, 0.86);
        wallB = vec3(0.63, 0.75, 0.73);
      } else if (kind == 3) {
        roofCol = vec3(0.84, 0.19, 0.22);
        wallA = vec3(0.76, 0.24, 0.25);
        wallB = vec3(0.54, 0.14, 0.16);
      } else if (kind == 4) {
        // 政务院落/学校/医院采用淡暖灰玉石白模区分于普通住宅
        roofCol = vec3(0.96, 0.94, 0.90);
        wallA = vec3(0.86, 0.83, 0.78);
        wallB = vec3(0.70, 0.68, 0.64);
      }
    }

    vec3 col;
    if (isRoof) {
      col = roofCol;
    } else if (isSlope) {
      // 工业厂房双坡采光屋面
      col = mix(wallA, roofCol, clamp(0.45 + 0.35 * norm.x + 0.25 * norm.z, 0.0, 1.0));
    } else {
      col = mix(wallB, wallA, clamp(sideTone, 0.0, 1.0)) * ao;

      // 精细模型立面层间腰线肌理（增强中高层建筑楼层感，恒定几何细节、无动态光照）
      if (vWorldZ > 12.0 && hRatio > 0.06 && hRatio < 0.92) {
        float fl = fract(vWorldZ * 0.21);
        float groove = smoothstep(0.0, 0.16, fl) * (1.0 - smoothstep(0.82, 1.0, fl));
        col *= mix(isDark ? 0.88 : 0.945, 1.0, groove);
      }

      // 顶部女儿墙锐利檐口描边
      if (hRatio > 0.89) {
        float rim = smoothstep(0.89, 1.0, hRatio);
        col = mix(col, roofCol, rim * (isDark ? 0.54 : 0.38));
      }

      // 暗夜底图楼层暖光窗带
      if (isDark && vWorldZ > 15.0) {
        float floorBand = step(0.56, fract(vWorldZ * 0.21));
        float winMask = step(0.44, fract((vWorldXY.x + vWorldXY.y) * 0.048));
        float lit = floorBand * winMask * smoothstep(0.12, 0.28, hRatio) * (1.0 - smoothstep(0.88, 0.98, hRatio));
        vec3 winColor = kind == 2 ? vec3(0.32, 0.86, 0.78) : vec3(0.96, 0.82, 0.52);
        col += winColor * lit * 0.24;
      }
    }

    // 选中镇街微亮聚焦 / 高风险镇街标杆楼顶微红提示
    if (tState > 1.5) {
      vec3 focusTint = isDark ? vec3(0.95, 0.81, 0.55) : vec3(0.96, 0.84, 0.76);
      col = mix(col, focusTint, isRoof ? 0.28 : 0.16);
    } else if (tState > 0.5 && kind == 1 && isRoof) {
      col = mix(col, vec3(0.85, 0.25, 0.24), isDark ? 0.35 : 0.22);
    }

    if (uFogAmount > 0.01) {
      vec3 fogColor = isDark ? vec3(0.12, 0.18, 0.28) : vec3(0.86, 0.90, 0.93);
      col = mix(col, fogColor, uFogAmount * mix(0.45, 0.20, clamp(hRatio, 0.0, 1.0)));
    }

    float alpha = uOpacity;
    if (uHasSelection > 0.5 && tState < 1.5) {
      alpha *= 0.68;
    }

    gl_FragColor = vec4(col, alpha);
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
  layer: any
  setAppearance: (dark: boolean, fogAmount?: number) => void
  setVisible: (v: boolean) => void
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

function computeVertCount(buildings: BuildingFootprint[], zonePolyLens: number[], treeCount: number): number {
  let verts = 0
  for (const b of buildings) {
    verts += 30 // 主体长方体（顶 2 三角 + 4 墙 8 三角 = 30 顶点）
    if (b.roofStyle === 'penthouse') verts += 30 // 屋顶退台机房
    else if (b.roofStyle === 'crown') verts += 60 // 两级政务冠顶
    else if (b.roofStyle === 'ridge') verts += 18 // 双坡采光脊（2 斜面 4 三角 + 2 山墙三角 = 6 三角 = 18 顶点）
  }
  for (const n of zonePolyLens) {
    verts += n * 3 + n * 6 // 顶面扇形 + 外围低边裙
  }
  verts += treeCount * 36 // 每棵六棱双锥树冠 = 12 三角 = 36 顶点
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

  // 一次性把全部建筑角点、公园/湖泊多边形顶点、树阵中心批量转换为高德 3D 世界坐标
  const flatLngLats: [number, number][] = []
  for (const b of buildings) {
    flatLngLats.push(b.corners[0], b.corners[1], b.corners[2], b.corners[3])
  }
  const zoneOffsets: { start: number; len: number }[] = []
  for (const z of zones) {
    zoneOffsets.push({ start: flatLngLats.length, len: z.polygon.length })
    for (const pt of z.polygon) flatLngLats.push(pt)
  }
  const treeOffset = flatLngLats.length
  for (const tr of trees) {
    flatLngLats.push(tr.center)
  }

  const worldPts: [number, number][] = customCoords.lngLatsToCoords(flatLngLats)
  if (!worldPts || worldPts.length !== flatLngLats.length) return null

  const FLOATS_PER_VERT = 9
  const maxVerts = computeVertCount(buildings, zones.map(z => z.polygon.length), trees.length)
  const vertexData = new Float32Array(maxVerts * FLOATS_PER_VERT)
  let ptr = 0

  const pushVert = (
    x: number, y: number, z: number,
    nx: number, ny: number, nz: number,
    hRatio: number, kind: number, tIdx: number,
  ) => {
    vertexData[ptr++] = x
    vertexData[ptr++] = y
    vertexData[ptr++] = z
    vertexData[ptr++] = nx
    vertexData[ptr++] = ny
    vertexData[ptr++] = nz
    vertexData[ptr++] = hRatio
    vertexData[ptr++] = kind
    vertexData[ptr++] = tIdx
  }

  const pushBoxGeom = (pts: [number, number][], z0: number, z1: number, kind: number, tIdx: number) => {
    const p0 = pts[0]!; const p1 = pts[1]!; const p2 = pts[2]!; const p3 = pts[3]!
    const area2 =
      (p0[0] * p1[1] - p1[0] * p0[1]) +
      (p1[0] * p2[1] - p2[0] * p1[1]) +
      (p2[0] * p3[1] - p3[0] * p2[1]) +
      (p3[0] * p0[1] - p0[0] * p3[1])
    const sign = area2 >= 0 ? 1 : -1

    // 屋顶 2 三角
    pushVert(p0[0], p0[1], z1, 0, 0, 1, 1, kind, tIdx)
    pushVert(p1[0], p1[1], z1, 0, 0, 1, 1, kind, tIdx)
    pushVert(p2[0], p2[1], z1, 0, 0, 1, 1, kind, tIdx)

    pushVert(p0[0], p0[1], z1, 0, 0, 1, 1, kind, tIdx)
    pushVert(p2[0], p2[1], z1, 0, 0, 1, 1, kind, tIdx)
    pushVert(p3[0], p3[1], z1, 0, 0, 1, 1, kind, tIdx)

    // 4 立面墙体
    for (let e = 0; e < 4; e++) {
      const a = pts[e]!
      const c = pts[(e + 1) % 4]!
      const dx = c[0] - a[0]
      const dy = c[1] - a[1]
      const len = Math.hypot(dx, dy) || 1
      const nx = (dy / len) * sign
      const ny = (-dx / len) * sign

      pushVert(a[0], a[1], z0, nx, ny, 0, 0, kind, tIdx)
      pushVert(c[0], c[1], z0, nx, ny, 0, 0, kind, tIdx)
      pushVert(c[0], c[1], z1, nx, ny, 0, 1, kind, tIdx)

      pushVert(a[0], a[1], z0, nx, ny, 0, 0, kind, tIdx)
      pushVert(c[0], c[1], z1, nx, ny, 0, 1, kind, tIdx)
      pushVert(a[0], a[1], z1, nx, ny, 0, 1, kind, tIdx)
    }
  }

  /** 工业厂房双坡采光屋脊（沿矩形长轴架设人字坡屋顶） */
  const pushGableRidge = (pts: [number, number][], zBase: number, ridgeH: number, kind: number, tIdx: number) => {
    const q = insetQuad(pts, 0.08)
    const p0 = q[0]!; const p1 = q[1]!; const p2 = q[2]!; const p3 = q[3]!
    const d01 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1])
    const d12 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1])
    // 沿较长边铺脊线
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

    // 坡面 1 (a0, a1, r1, r0)
    pushVert(a0[0], a0[1], zBase, sx * 0.65, sy * 0.65, 0.76, 0.85, kind, tIdx)
    pushVert(a1[0], a1[1], zBase, sx * 0.65, sy * 0.65, 0.76, 0.85, kind, tIdx)
    pushVert(r1[0], r1[1], zTop, sx * 0.65, sy * 0.65, 0.76, 1.0, kind, tIdx)

    pushVert(a0[0], a0[1], zBase, sx * 0.65, sy * 0.65, 0.76, 0.85, kind, tIdx)
    pushVert(r1[0], r1[1], zTop, sx * 0.65, sy * 0.65, 0.76, 1.0, kind, tIdx)
    pushVert(r0[0], r0[1], zTop, sx * 0.65, sy * 0.65, 0.76, 1.0, kind, tIdx)

    // 坡面 2 (a2, a3, r0, r1)
    pushVert(a2[0], a2[1], zBase, -sx * 0.65, -sy * 0.65, 0.76, 0.85, kind, tIdx)
    pushVert(a3[0], a3[1], zBase, -sx * 0.65, -sy * 0.65, 0.76, 0.85, kind, tIdx)
    pushVert(r0[0], r0[1], zTop, -sx * 0.65, -sy * 0.65, 0.76, 1.0, kind, tIdx)

    pushVert(a2[0], a2[1], zBase, -sx * 0.65, -sy * 0.65, 0.76, 0.85, kind, tIdx)
    pushVert(r0[0], r0[1], zTop, -sx * 0.65, -sy * 0.65, 0.76, 1.0, kind, tIdx)
    pushVert(r1[0], r1[1], zTop, -sx * 0.65, -sy * 0.65, 0.76, 1.0, kind, tIdx)

    // 两端山墙三角
    pushVert(a3[0], a3[1], zBase, -dx / len, -dy / len, 0, 0.85, kind, tIdx)
    pushVert(a0[0], a0[1], zBase, -dx / len, -dy / len, 0, 0.85, kind, tIdx)
    pushVert(r0[0], r0[1], zTop, -dx / len, -dy / len, 0, 1.0, kind, tIdx)

    pushVert(a1[0], a1[1], zBase, dx / len, dy / len, 0, 0.85, kind, tIdx)
    pushVert(a2[0], a2[1], zBase, dx / len, dy / len, 0, 0.85, kind, tIdx)
    pushVert(r1[0], r1[1], zTop, dx / len, dy / len, 0, 1.0, kind, tIdx)
  }

  // ── 1. 先写入公园绿地台基与湖泊水系（确保自然衬托在建筑下方） ──
  for (let zi = 0; zi < zones.length; zi++) {
    const z = zones[zi]!
    const off = zoneOffsets[zi]!
    const matKind = z.kind === 'water' ? 6 : 5
    const elev = z.elevation
    let cx = 0; let cy = 0
    for (let k = 0; k < off.len; k++) {
      const pt = worldPts[off.start + k]!
      cx += pt[0]; cy += pt[1]
    }
    cx /= off.len; cy /= off.len

    for (let k = 0; k < off.len; k++) {
      const a = worldPts[off.start + k]!
      const b = worldPts[off.start + ((k + 1) % off.len)]!
      // 顶面三角扇
      pushVert(cx, cy, elev, 0, 0, 1, 1, matKind, 0)
      pushVert(a[0], a[1], elev, 0, 0, 1, 1, matKind, 0)
      pushVert(b[0], b[1], elev, 0, 0, 1, 1, matKind, 0)
      // 柔和微抬边缘裙
      const dx = b[0] - a[0]; const dy = b[1] - a[1]
      const len = Math.hypot(dx, dy) || 1
      const nx = dy / len; const ny = -dx / len
      pushVert(a[0], a[1], 0.1, nx, ny, 0, 0, matKind, 0)
      pushVert(b[0], b[1], 0.1, nx, ny, 0, 0, matKind, 0)
      pushVert(b[0], b[1], elev, nx, ny, 0, 1, matKind, 0)

      pushVert(a[0], a[1], 0.1, nx, ny, 0, 0, matKind, 0)
      pushVert(b[0], b[1], elev, nx, ny, 0, 1, matKind, 0)
      pushVert(a[0], a[1], elev, nx, ny, 0, 1, matKind, 0)
    }
  }

  // ── 2. 写入全部复合三维楼宇建筑（主体 + 退台机房 / 工业屋脊 / 礼仪冠顶） ──
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!
    const pts: [number, number][] = [
      worldPts[i * 4]!,
      worldPts[i * 4 + 1]!,
      worldPts[i * 4 + 2]!,
      worldPts[i * 4 + 3]!,
    ]
    const z0 = b.baseHeight ?? 0
    const z1 = b.height
    const kind = b.kind
    const tIdx = townIdxMap.get(b.townId) ?? 0

    pushBoxGeom(pts, z0, z1, kind, tIdx)

    if (b.roofStyle === 'penthouse') {
      const pent = insetQuad(pts, 0.34)
      pushBoxGeom(pent, z1, z1 + Math.min(7.5, Math.max(4, (z1 - z0) * 0.13)), kind, tIdx)
    } else if (b.roofStyle === 'crown') {
      const tier1 = insetQuad(pts, 0.24)
      const tier2 = insetQuad(pts, 0.56)
      pushBoxGeom(tier1, z1, z1 + 7, kind, tIdx)
      pushBoxGeom(tier2, z1 + 7, z1 + 15, kind, tIdx)
    } else if (b.roofStyle === 'ridge') {
      pushGableRidge(pts, z1, Math.min(6.5, Math.max(3.2, (z1 - z0) * 0.28)), kind, tIdx)
    }
  }

  // ── 3. 写入六棱低多边形微缩树冠阵（公园/湿地/主干道/小区中庭） ──
  const HEX_COS = [1, 0.5, -0.5, -1, -0.5, 0.5]
  const HEX_SIN = [0, 0.866025, 0.866025, 0, -0.866025, -0.866025]
  for (let i = 0; i < trees.length; i++) {
    const tr = trees[i]!
    const c = worldPts[treeOffset + i]!
    const r = tr.radius
    const zBot = 1.6
    const zMid = 1.6 + tr.height * 0.48
    const zTop = 1.6 + tr.height

    for (let s = 0; s < 6; s++) {
      const s2 = (s + 1) % 6
      const ax = c[0] + HEX_COS[s]! * r
      const ay = c[1] + HEX_SIN[s]! * r
      const bx = c[0] + HEX_COS[s2]! * r
      const by = c[1] + HEX_SIN[s2]! * r
      const nx = (HEX_COS[s]! + HEX_COS[s2]!) * 0.5
      const ny = (HEX_SIN[s]! + HEX_SIN[s2]!) * 0.5

      // 下半树冠棱面
      pushVert(c[0], c[1], zBot, nx * 0.7, ny * 0.7, -0.4, 0.15, 7, 0)
      pushVert(ax, ay, zMid, nx * 0.85, ny * 0.85, 0.2, 0.62, 7, 0)
      pushVert(bx, by, zMid, nx * 0.85, ny * 0.85, 0.2, 0.62, 7, 0)

      // 上半树冠棱面
      pushVert(ax, ay, zMid, nx * 0.72, ny * 0.72, 0.68, 0.65, 7, 0)
      pushVert(bx, by, zMid, nx * 0.72, ny * 0.72, 0.68, 0.65, 7, 0)
      pushVert(c[0], c[1], zTop, nx * 0.45, ny * 0.45, 0.9, 1.0, 7, 0)
    }
  }

  const totalVerts = ptr / FLOATS_PER_VERT
  let isDark = initialDark
  let fogAmount = initialFog
  let visible = true
  const townStates = new Float32Array(15)
  let hasSelection = 0

  let glRef: any = null
  let program: WebGLProgram | null = null
  let vbo: WebGLBuffer | null = null
  let vao: any = null
  let vaoExt: any = null

  let uMVP: WebGLUniformLocation | null = null
  let uHeightScale: WebGLUniformLocation | null = null
  let uDarkLoc: WebGLUniformLocation | null = null
  let uFogAmountLoc: WebGLUniformLocation | null = null
  let uOpacityLoc: WebGLUniformLocation | null = null
  let uTownStateLoc: WebGLUniformLocation | null = null
  let uHasSelLoc: WebGLUniformLocation | null = null

  const bindVao = (v: any) => {
    if (!glRef) return
    if (typeof glRef.bindVertexArray === 'function') glRef.bindVertexArray(v)
    else if (vaoExt) vaoExt.bindVertexArrayOES(v)
  }

  const layer = new AMap.GLCustomLayer({
    zIndex: 26,
    visible: true,
    init: (gl: any) => {
      try {
        glRef = gl
        const prog = createProgram(gl, VERT_SRC, FRAG_SRC)
        if (!prog) return
        program = prog

        uMVP = gl.getUniformLocation(prog, 'uMVP')
        uHeightScale = gl.getUniformLocation(prog, 'uHeightScale')
        uDarkLoc = gl.getUniformLocation(prog, 'uDark')
        uFogAmountLoc = gl.getUniformLocation(prog, 'uFogAmount')
        uOpacityLoc = gl.getUniformLocation(prog, 'uOpacity')
        uTownStateLoc = gl.getUniformLocation(prog, 'uTownState')
        uHasSelLoc = gl.getUniformLocation(prog, 'uHasSelection')

        const isWebGL2 = typeof gl.createVertexArray === 'function'
        if (!isWebGL2) vaoExt = gl.getExtension('OES_vertex_array_object')
        const prevVao = isWebGL2
          ? gl.getParameter(gl.VERTEX_ARRAY_BINDING)
          : vaoExt
            ? gl.getParameter(vaoExt.VERTEX_ARRAY_BINDING_OES)
            : null
        const prevBuf = gl.getParameter(gl.ARRAY_BUFFER_BINDING)

        vbo = gl.createBuffer()
        gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
        gl.bufferData(gl.ARRAY_BUFFER, vertexData.subarray(0, ptr), gl.STATIC_DRAW)

        const stride = FLOATS_PER_VERT * 4
        vao = isWebGL2 ? gl.createVertexArray() : vaoExt ? vaoExt.createVertexArrayOES() : null
        if (vao) bindVao(vao)
        gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
        const aPos = gl.getAttribLocation(prog, 'aPos')
        const aNorm = gl.getAttribLocation(prog, 'aNorm')
        const aMeta = gl.getAttribLocation(prog, 'aMeta')
        if (aPos >= 0) { gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, stride, 0) }
        if (aNorm >= 0) { gl.enableVertexAttribArray(aNorm); gl.vertexAttribPointer(aNorm, 3, gl.FLOAT, false, stride, 12) }
        if (aMeta >= 0) { gl.enableVertexAttribArray(aMeta); gl.vertexAttribPointer(aMeta, 3, gl.FLOAT, false, stride, 24) }

        if (vao) bindVao(prevVao)
        gl.bindBuffer(gl.ARRAY_BUFFER, prevBuf)
      } catch { /* 静默降级 */ }
    },
    render: (glArg?: any) => {
      const gl = glArg || glRef
      if (!gl || !visible || !program || !vbo) return
      try {
        const mvp = customCoords.getMVPMatrix?.() || buildMvpFromCamera(customCoords.getCameraParams?.(), gl)
        if (!mvp) return

        const zoom = Number(map.getZoom?.() || 11)
        const pitch = Number(map.getPitch?.() || 0)
        const baseScale = Math.max(1.35, Math.min(15.5, 13.5 * Math.pow(2, (11.0 - zoom) * 0.74)))
        const heightScale = pitch < 4 ? 0.25 : baseScale
        const opacity = zoom >= 15.8 ? 0.80 : 0.96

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

        gl.useProgram(program)
        if (vao) {
          bindVao(vao)
        } else {
          gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
          const stride = FLOATS_PER_VERT * 4
          const aPos = gl.getAttribLocation(program, 'aPos')
          const aNorm = gl.getAttribLocation(program, 'aNorm')
          const aMeta = gl.getAttribLocation(program, 'aMeta')
          if (aPos >= 0) { gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, stride, 0) }
          if (aNorm >= 0) { gl.enableVertexAttribArray(aNorm); gl.vertexAttribPointer(aNorm, 3, gl.FLOAT, false, stride, 12) }
          if (aMeta >= 0) { gl.enableVertexAttribArray(aMeta); gl.vertexAttribPointer(aMeta, 3, gl.FLOAT, false, stride, 24) }
        }

        gl.uniformMatrix4fv(uMVP, false, mvp)
        gl.uniform1f(uHeightScale, heightScale)
        gl.uniform1f(uDarkLoc, isDark ? 1 : 0)
        gl.uniform1f(uFogAmountLoc, fogAmount)
        gl.uniform1f(uOpacityLoc, opacity)
        gl.uniform1fv(uTownStateLoc, townStates)
        gl.uniform1f(uHasSelLoc, hasSelection)

        gl.enable(gl.DEPTH_TEST)
        gl.depthMask(true)
        gl.depthFunc(gl.LEQUAL)
        gl.enable(gl.BLEND)
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
        gl.disable(gl.CULL_FACE)

        gl.drawArrays(gl.TRIANGLES, 0, totalVerts)

        if (vao) bindVao(prevVao)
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

  const refresh = () => {
    try { map.render?.() } catch { /* noop */ }
  }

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
    layer,
    setAppearance(dark: boolean, fog = 0) {
      isDark = dark
      fogAmount = fog
      refresh()
    },
    setVisible(v: boolean) {
      if (visible !== v) {
        visible = v
        if (v) layer.show?.()
        else layer.hide?.()
      }
      refresh()
    },
    setTownStates(selectedId: string, highIds: Set<string>) {
      updateTownStatesOnly(selectedId, highIds)
      refresh()
    },
    sync(dark: boolean, fog: number, selectedId: string, highIds: Set<string>, v: boolean) {
      isDark = dark
      fogAmount = fog
      updateTownStatesOnly(selectedId, highIds)
      if (visible !== v) {
        visible = v
        if (v) layer.show?.()
        else layer.hide?.()
      }
      refresh()
    },
    destroy() {
      try {
        if (glRef) {
          if (vbo) glRef.deleteBuffer(vbo)
          if (program) glRef.deleteProgram(program)
          if (vao) {
            if (typeof glRef.deleteVertexArray === 'function') glRef.deleteVertexArray(vao)
            else if (vaoExt) vaoExt.deleteVertexArrayOES(vao)
          }
        }
      } catch { /* noop */ }
      program = null
      vbo = null
      vao = null
      glRef = null
    },
  }
}
