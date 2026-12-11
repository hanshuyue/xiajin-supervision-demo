/**
 * 高德 JS API 2.0 免费原生 WebGL 全域三维沙盘引擎（基于 AMap.GLCustomLayer）。
 * - 零第三方 3D 库依赖、零高德付费接口调用；
 * - 全缩放连续稳定渲染（zoom 8..20 无断崖淡出、无空档崩坏）：
 *   1) 全程绘制轻量化多色建筑体块、水系公园与三色微缩树阵，高度倍率随缩放平滑过渡至 1:1 实景比例；
 *   2) 严格执行完整 WebGL 状态快照/复原与深度缓冲隔离，彻底避免污染高德底图道路标牌、文字与矢量图层；
 *   3) 全缩放叠加夏津县界低矮浮雕边 + 最外围 720m 贴地柔和羽化光圈（fxType = 4）及可选波纹/飞线。
 */
import { towns } from '@/mock/geo'
import { countyOutlineLngLat, waterwaysLngLat, XIAJIN_CENTER, XIAJIN_HQ_LNGLAT, type MapPoint } from '@/mock/xiajin-map'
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

// ── Shader 1：宏观三维楼宇白模 + 景观水系 + 三色树阵（全量预计算移入顶点着色器，片元零 sin/cos/sqrt 循环） ──
const BLD_VERT_SRC = `
  precision highp float;
  attribute vec3 aPos;
  attribute vec3 aNorm;
  attribute vec3 aMeta; // x: heightRatio(0..1), y: matKind(0..9), z: townIndex(-1..14)

  uniform mat4 uMVP;
  uniform float uHeightScale;
  uniform float uTownState[15];
  uniform vec2 uWaveOrigin;
  uniform float uWaveRadius;
  uniform float uWaveActive;

  varying vec3 vNorm;
  varying vec3 vMeta;
  varying float vWorldZ;
  varying vec2 vWorldXY;
  varying float vTownState;
  varying float vBldTint;
  varying float vWaveDist;

  float getTownState(int idx) {
    for (int i = 0; i < 15; i++) {
      if (i == idx) return uTownState[i];
    }
    return 0.0;
  }

  void main() {
    float z = aPos.z * uHeightScale;
    float wDist = length(aPos.xy - uWaveOrigin);
    vWaveDist = wDist;
    if (uWaveActive > 0.5) {
      float kindF = floor(aMeta.y + 0.5);
      // 建筑与树阵随长河同款晨光扫楼波自花园街49号向外柔和苏醒，湖泊绿地台基保持贴地不动
      if (kindF < 4.5 || kindF > 6.5) {
        float passed = 1.0 - smoothstep(uWaveRadius - 680.0, uWaveRadius + 160.0, wDist);
        z *= mix(0.28, 1.0, passed);
      }
    }
    int tIdx = int(aMeta.z + 0.5);
    vNorm = aNorm;
    vMeta = aMeta;
    vWorldZ = aPos.z;
    vWorldXY = aPos.xy;
    vTownState = tIdx >= 0 ? getTownState(tIdx) : 0.0;
    vBldTint = fract(sin(dot(floor(aPos.xy * 0.012), vec2(12.9898, 78.233))) * 43758.5453);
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
  varying float vBldTint;
  varying float vWaveDist;

  uniform float uDark;
  uniform float uFogAmount;
  uniform float uOpacity;
  uniform float uHasSelection;
  uniform float uFocusedBuilding;
  uniform float uTime;
  uniform float uWaveRadius;
  uniform float uWaveActive;

  void main() {
    float hRatio = vMeta.x;
    int kind = int(vMeta.y + 0.5);
    bool isDark = uDark > 0.5;
    vec3 norm = vNorm;

    float tState = vTownState;
    bool isRoof = norm.z > 0.65;
    bool isSlope = norm.z > 0.15 && norm.z <= 0.65;

    // ── 景观绿地、青瓷水系与三色立体微缩树阵（kind 5..9） ──
    if (kind >= 5) {
      vec3 lCol;
      float sunLight = clamp(0.56 + 0.28 * norm.x - 0.18 * norm.y + 0.34 * norm.z, 0.25, 1.0);
      if (kind == 5) {
        vec3 gA = isDark ? vec3(0.11, 0.22, 0.20) : vec3(0.79, 0.87, 0.74);
        vec3 gB = isDark ? vec3(0.15, 0.28, 0.24) : vec3(0.85, 0.91, 0.80);
        lCol = mix(gA, gB, vBldTint) * mix(0.84, 1.0, norm.z);
      } else if (kind == 6) {
        // 惠津湖 / 滨水景观（融合长河水系多向风斑波纹与太阳碎金微光）
        float gust = 0.5 + 0.5 * sin(vWorldXY.x * 0.008 + vWorldXY.y * 0.006 + uTime * 0.28);
        vec2 wp = vWorldXY * 0.022 + vec2(gust * 0.45, sin(vWorldXY.x * 0.012 + gust * 1.4) * 0.35);
        float longWave = sin(dot(wp, vec2(0.52, 1.31)) - uTime * 0.85);
        float crossWave = sin(dot(wp, vec2(-1.48, 2.55)) + longWave * 0.85 + uTime * 1.12);
        float capillary = sin(dot(wp, vec2(1.87, 4.86)) + crossWave * 1.05 - uTime * 1.55);
        float waveMix = 0.42 * longWave + 0.34 * crossWave + 0.24 * capillary;
        float windPatch = 0.5 + 0.5 * sin(vWorldXY.x * 0.015 - vWorldXY.y * 0.011 + uTime * 0.34);
        float streak = smoothstep(0.42, 0.92, 0.5 + 0.5 * waveMix) * smoothstep(0.38, 0.84, windPatch);
        vec3 wBase = isDark ? vec3(0.06, 0.24, 0.42) : vec3(0.26, 0.63, 0.78);
        vec3 wHi = isDark ? vec3(0.28, 0.74, 0.90) : vec3(0.76, 0.94, 0.98);
        lCol = mix(wBase, wHi, clamp((0.5 + 0.5 * waveMix) * (isDark ? 0.46 : 0.40) + streak * 0.38, 0.0, 0.88));
      } else if (kind == 7) {
        vec3 sh = isDark ? vec3(0.11, 0.26, 0.20) : vec3(0.24, 0.48, 0.31);
        vec3 hi = isDark ? vec3(0.26, 0.50, 0.37) : vec3(0.46, 0.70, 0.48);
        lCol = mix(sh, hi, sunLight);
      } else if (kind == 8) {
        vec3 sh = isDark ? vec3(0.17, 0.35, 0.24) : vec3(0.39, 0.61, 0.36);
        vec3 hi = isDark ? vec3(0.36, 0.60, 0.42) : vec3(0.66, 0.82, 0.54);
        lCol = mix(sh, hi, sunLight);
      } else {
        vec3 sh = isDark ? vec3(0.46, 0.38, 0.18) : vec3(0.72, 0.58, 0.28);
        vec3 hi = isDark ? vec3(0.76, 0.65, 0.34) : vec3(0.92, 0.81, 0.46);
        lCol = mix(sh, hi, sunLight);
      }
      if (uFogAmount > 0.01) {
        vec3 fogColor = isDark ? vec3(0.12, 0.18, 0.28) : vec3(0.88, 0.91, 0.93);
        lCol = mix(lCol, fogColor, uFogAmount * 0.32);
      }
      gl_FragColor = vec4(lCol, uOpacity);
      return;
    }

    float sideTone = 0.52 + 0.25 * norm.x - 0.18 * norm.y;
    // 长河同款接地接触阴影（Contact AO）与细腻玻璃层纹
    float ao = mix(0.72, 1.0, smoothstep(0.0, 0.34, clamp(hRatio, 0.0, 1.0)));
    float bldTint = vBldTint;
    float floorSine = abs(sin(vWorldZ * 0.55));
    float floorBand = smoothstep(0.84, 0.96, floorSine);

    vec3 roofCol;
    vec3 wallA;
    vec3 wallB;

    if (isDark) {
      // 墨蓝夜景：分色蓝灰住宅 + 暖金商办 + 青瓷经开 + 朱砂县纪委 + 黛青公建
      roofCol = mix(vec3(0.22, 0.34, 0.50), vec3(0.28, 0.38, 0.54), bldTint);
      wallA = vec3(0.17, 0.26, 0.40);
      wallB = vec3(0.10, 0.16, 0.27);
      if (kind == 1) {
        roofCol = vec3(0.36, 0.44, 0.58);
        wallA = vec3(0.24, 0.33, 0.46);
        wallB = vec3(0.14, 0.20, 0.31);
      } else if (kind == 2) {
        roofCol = vec3(0.22, 0.52, 0.50);
        wallA = vec3(0.15, 0.36, 0.38);
        wallB = vec3(0.09, 0.22, 0.25);
      } else if (kind == 3) {
        roofCol = vec3(0.82, 0.26, 0.28);
        wallA = vec3(0.42, 0.34, 0.31);
        wallB = vec3(0.25, 0.20, 0.20);
      } else if (kind == 4) {
        roofCol = vec3(0.32, 0.47, 0.62);
        wallA = vec3(0.21, 0.31, 0.44);
        wallB = vec3(0.12, 0.19, 0.30);
      }
    } else {
      // 真实自然日景：暖象牙/浅陶沙多色住宅 + 暖香槟玻璃幕墙商办 + 浅海蓝经开厂房 + 朱砂鎏金县纪委 + 黛青屋顶公建
      roofCol = mix(vec3(0.98, 0.96, 0.90), vec3(0.93, 0.86, 0.77), bldTint * 0.75);
      wallA = mix(vec3(0.95, 0.92, 0.87), vec3(0.91, 0.86, 0.79), bldTint * 0.6);
      wallB = mix(vec3(0.82, 0.78, 0.72), vec3(0.77, 0.72, 0.65), bldTint * 0.6);
      if (kind == 1) {
        roofCol = vec3(0.94, 0.88, 0.77);
        wallA = vec3(0.84, 0.89, 0.92);
        wallB = vec3(0.68, 0.75, 0.80);
      } else if (kind == 2) {
        roofCol = vec3(0.50, 0.74, 0.72);
        wallA = vec3(0.90, 0.95, 0.94);
        wallB = vec3(0.74, 0.83, 0.82);
      } else if (kind == 3) {
        roofCol = vec3(0.78, 0.22, 0.24);
        wallA = vec3(0.93, 0.88, 0.80);
        wallB = vec3(0.78, 0.72, 0.64);
      } else if (kind == 4) {
        roofCol = vec3(0.45, 0.60, 0.71);
        wallA = vec3(0.95, 0.92, 0.86);
        wallB = vec3(0.81, 0.78, 0.72);
      }
    }

    vec3 col;
    if (isRoof) {
      col = roofCol;
    } else if (isSlope) {
      col = mix(wallA, roofCol, clamp(0.52 + 0.32 * norm.x + 0.24 * norm.z, 0.0, 1.0));
    } else {
      vec3 wallGrad = mix(wallB, wallA, clamp(sideTone * 0.68 + pow(clamp(hRatio, 0.0, 1.0), 0.76) * 0.32, 0.0, 1.0));
      wallGrad = mix(wallGrad, isDark ? roofCol : wallA * 0.92, floorBand * (isDark ? 0.24 : 0.14));
      col = wallGrad * ao;
      // 顶层女儿墙与县纪委呼吸鎏金檐口
      if (hRatio > 0.90) {
        float rim = smoothstep(0.90, 1.0, hRatio);
        float hqBreath = kind == 3 ? (0.72 + 0.28 * sin(uTime * 2.4)) : 1.0;
        vec3 rimCol = kind == 3 ? vec3(0.98, 0.84, 0.48) * hqBreath : roofCol;
        col = mix(col, rimCol, rim * (kind == 3 ? 0.88 : (isDark ? 0.48 : 0.38)));
      }
      // 夜景细腻暖金窗光（融合长河晶格楼层光带）
      if (isDark && vWorldZ > 12.0 && hRatio > 0.14 && hRatio < 0.89) {
        float litBand = step(0.60, fract(vWorldZ * 0.18));
        float litDot = step(0.54, fract((vWorldXY.x + vWorldXY.y) * 0.045));
        vec3 winCol = kind == 2 ? vec3(0.42, 0.84, 0.78) : vec3(0.96, 0.83, 0.56);
        col += winCol * litBand * litDot * 0.22;
      }
    }

    // 指挥中心入场晨光波峰（自花园街49号辐射全城）
    if (uWaveActive > 0.5) {
      float wDelta = (vWaveDist - uWaveRadius) / 180.0;
      float wRing = exp(-(wDelta * wDelta));
      vec3 waveCol = isDark ? vec3(0.95, 0.80, 0.48) : vec3(0.98, 0.84, 0.52);
      col = mix(col, waveCol, wRing * (isRoof ? 0.36 : 0.24));
    }

    // 选中镇街仅做柔和象牙金提亮，不再给高危镇街压大红屋顶色块
    if (tState > 1.5) {
      vec3 focusTint = isDark ? vec3(0.95, 0.83, 0.58) : vec3(0.99, 0.94, 0.84);
      col = mix(col, focusTint, isRoof ? 0.16 : 0.10);
    }

    if (uFogAmount > 0.01) {
      vec3 fogColor = isDark ? vec3(0.12, 0.18, 0.28) : vec3(0.88, 0.91, 0.93);
      col = mix(col, fogColor, uFogAmount * mix(0.42, 0.18, clamp(hRatio, 0.0, 1.0)));
    }

    if (uFocusedBuilding > 0.5) {
      vec3 fCol = isRoof ? vec3(0.76, 0.20, 0.23) : mix(col, vec3(0.92, 0.80, 0.54), hRatio > 0.86 ? 0.72 : 0.20);
      col = mix(col, fCol, isRoof ? 0.86 : 0.64);
    }
    // 选中特定镇街时，其余镇街柔和退晕降饱和度，保持 100% 不透明以杜绝深度穿帮
    if (uHasSelection > 0.5 && tState < 1.5 && uFocusedBuilding < 0.5) {
      vec3 muted = isDark ? vec3(0.11, 0.16, 0.24) : vec3(0.84, 0.85, 0.83);
      col = mix(col, muted, 0.38);
    }
    gl_FragColor = vec4(col, uOpacity);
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
  uniform float uZoom;

  void main() {
    float t = vFx.x;
    int fxType = int(vFx.y + 0.5);
    float phase = vFx.z;
    vec3 col = vColor.rgb;
    float alpha = vColor.a;

    if (fxType == 0) {
      // 长河同款 3D 县界柔和羽化光幕：贴地清晰赤红边线 + 向上柔退 + 三股沉稳巡游鎏金波峰
      float baseRim = smoothstep(0.12, 0.0, t);
      float fade = pow(1.0 - clamp(t, 0.0, 1.0), 2.55);
      float p1 = fract(phase * 3.0 - uTime * 0.068);
      float pulse = exp(-pow((p1 - 0.94) / 0.042, 2.0)) + pow(p1, 4.2) * (1.0 - smoothstep(0.94, 1.0, p1)) * 0.65;
      pulse = clamp(pulse, 0.0, 1.2) * (0.45 + 0.55 * smoothstep(0.38, 0.0, t));
      vec3 flowCol = uDark > 0.5 ? vec3(0.98, 0.78, 0.48) : vec3(0.96, 0.36, 0.24);
      col = mix(col, flowCol, min(0.82, pulse * 0.72));
      col = mix(col, vec3(1.0, 0.92, 0.70), baseRim * (0.36 + pulse * 0.45));
      alpha = alpha * (fade * (0.62 + pulse * 0.48) + baseRim * (0.38 + pulse * 0.42));
    } else if (fxType == 2) {
      // 地面细纹脉冲扩散波纹环（克制纤细，无垂直大光柱）
      float wave = fract(t * 2.0 - uTime * 0.42 + phase);
      float ring = smoothstep(0.74, 0.94, wave) * (1.0 - smoothstep(0.94, 1.0, wave));
      float outerFade = (1.0 - t) * smoothstep(0.08, 0.24, t);
      float edge = smoothstep(0.86, 0.96, t) * (1.0 - smoothstep(0.96, 1.0, t));
      alpha = alpha * (ring * outerFade * 1.35 + edge * 0.5);
    } else if (fxType == 4) {
      // 县域最外围贴地柔和光圈（与三股环县赤金波峰同频呼吸）
      float innerRim = smoothstep(0.20, 0.0, t);
      float softHalo = pow(1.0 - clamp(t, 0.0, 1.0), 1.95);
      float outerRing = smoothstep(0.56, 0.64, t) * (1.0 - smoothstep(0.64, 0.74, t));
      float p1 = fract(phase * 3.0 - uTime * 0.068);
      float trail = pow(p1, 4.0) * (1.0 - smoothstep(0.95, 1.0, p1));
      float nose = exp(-pow((p1 - 0.96) / 0.032, 2.0));
      vec3 glowRed = uDark > 0.5 ? vec3(0.96, 0.40, 0.34) : vec3(0.88, 0.24, 0.22);
      col = mix(col, glowRed, innerRim * (0.35 + trail * 0.55));
      col = mix(col, vec3(1.0, 0.90, 0.68), innerRim * nose * 0.76);
      alpha = alpha * (softHalo * (0.76 + trail * 0.36) + innerRim * (0.46 + trail * 0.62) + outerRing * 0.24);
    } else if (fxType == 5) {
      // 自然宣瓷青绿动态河流水系（长河多向风斑波纹 + 细腻顺流微光）
      float across = clamp(phase, 0.0, 1.0);
      float bankSoft = smoothstep(0.0, 0.28, across) * smoothstep(1.0, 0.72, across);
      float centerChannel = sin(across * 3.14159);
      float ripple1 = 0.5 + 0.5 * sin(t * 20.0 - uTime * 1.85 + sin(across * 6.283) * 1.2);
      float ripple2 = 0.5 + 0.5 * sin(t * 34.0 - uTime * 2.65 - across * 4.5);
      float windPatch = 0.5 + 0.5 * sin(t * 7.5 - uTime * 0.55 + across * 2.1);
      float silkWave = pow(max(0.0, sin(t * 9.0 - uTime * 1.45 + across * 1.8)), 5.0) * centerChannel * (0.55 + 0.45 * windPatch);
      vec3 deepWater = uDark > 0.5 ? vec3(0.07, 0.30, 0.48) : vec3(0.24, 0.62, 0.76);
      vec3 lightWave = uDark > 0.5 ? vec3(0.36, 0.78, 0.90) : vec3(0.76, 0.94, 0.97);
      col = mix(deepWater, col, 0.45 + 0.35 * centerChannel);
      col = mix(col, lightWave, clamp(ripple1 * 0.22 + ripple2 * 0.14 + silkWave * 0.46, 0.0, 0.88));
      alpha = alpha * bankSoft * (0.68 + 0.22 * centerChannel);
    } else if (fxType == 6) {
      // 最外围红线专属环县流光丝带：三股沉稳朱砂鎏金流光沿全县边界无缝均速巡游（近景自动收束）
      float across = clamp(t, 0.0, 1.0);
      float edgePow = mix(1.45, 6.0, clamp((uZoom - 10.6) / 4.2, 0.0, 1.0));
      float core = pow(max(0.0, sin(across * 3.14159)), edgePow);
      float p1 = fract(phase * 3.0 - uTime * 0.068);
      float tail = pow(p1, 4.0) * (1.0 - smoothstep(0.95, 1.0, p1));
      float nose = exp(-pow((p1 - 0.96) / 0.028, 2.0));
      float micro = 0.90 + 0.10 * sin(phase * 56.54867 - uTime * 1.8);
      vec3 baseRed = uDark > 0.5 ? vec3(0.84, 0.24, 0.28) : vec3(0.76, 0.14, 0.18);
      vec3 flowVermilion = uDark > 0.5 ? vec3(1.0, 0.42, 0.34) : vec3(0.96, 0.28, 0.22);
      vec3 giltTip = vec3(1.0, 0.91, 0.66);
      col = mix(baseRed, flowVermilion, min(1.0, tail * 0.92 + nose * 0.45));
      col = mix(col, giltTip, nose * (0.65 + 0.35 * core));
      alpha = alpha * core * (0.30 * micro + tail * 0.72 + nose * 0.48);
    } else if (fxType == 7) {
      // 县纪委监委（花园街49号）贴地双环逆向旋转罗盘准星 + 双波同心扩散涟漪（长河同款无高光柱精雕设计）
      vec2 uv = vec2(t, phase) * 2.0 - 1.0;
      float r = length(uv);
      if (r > 1.0) discard;
      float ang = r > 0.002 ? atan(uv.y, uv.x) : 0.0;

      // 外圈 36 刻度顺时针慢旋 + 扫掠校位弧
      float aOuter = ang + uTime * 0.18;
      float tickCos = cos(aOuter * 36.0);
      float outerTicks = smoothstep(0.78, 0.92, tickCos) * smoothstep(0.78, 0.81, r) * (1.0 - smoothstep(0.87, 0.895, r));
      float arcAngle = mod(aOuter + 6.283185, 6.283185);
      float outerArc = smoothstep(0.0, 0.28, arcAngle) * (1.0 - smoothstep(1.45, 1.95, arcAngle)) * smoothstep(0.90, 0.92, r) * (1.0 - smoothstep(0.945, 0.97, r));

      // 内圈 12 节逆时针细虚线环
      float aInner = ang - uTime * 0.26;
      float innerDash = smoothstep(0.28, 0.58, cos(aInner * 12.0)) * smoothstep(0.54, 0.565, r) * (1.0 - smoothstep(0.59, 0.615, r));

      // 双层交错向外扩散的贴地水波涟漪
      float w1 = fract(uTime * 0.30);
      float w2 = fract(uTime * 0.30 + 0.5);
      float rr1 = mix(0.24, 0.96, w1);
      float rr2 = mix(0.24, 0.96, w2);
      float rp1 = (1.0 - smoothstep(0.0, 0.036, abs(r - rr1))) * (1.0 - w1) * 0.72;
      float rp2 = (1.0 - smoothstep(0.0, 0.036, abs(r - rr2))) * (1.0 - w2) * 0.72;

      float coreGlow = exp(-r * r * 6.5) * 0.32;
      vec3 crimsonCol = uDark > 0.5 ? vec3(0.95, 0.34, 0.36) : vec3(0.82, 0.15, 0.19);
      vec3 giltCol = vec3(0.97, 0.82, 0.48);

      float goldWeight = clamp(outerTicks + innerDash * 0.85 + coreGlow * 0.6, 0.0, 1.0);
      col = mix(crimsonCol, giltCol, goldWeight);
      alpha = alpha * (outerTicks * 0.68 + outerArc * 0.78 + innerDash * 0.62 + rp1 + rp2 + coreGlow);
    } else {
      // 长河同款双彗星反相巡航督办弧线（t 为 0 起点 -> 1 终点）
      float head1 = fract(uTime * 0.28 + phase);
      float dist1 = fract(head1 - t);
      float comet1 = exp(-dist1 * 9.5);
      float head2 = fract(head1 + 0.5);
      float dist2 = fract(head2 - t);
      float comet2 = exp(-dist2 * 11.5) * 0.62;
      float comet = max(comet1, comet2);
      float baseLine = 0.24;
      col = mix(col, vec3(1.0, 0.96, 0.82), clamp(comet * 0.86, 0.0, 1.0));
      alpha = alpha * (baseLine + comet * 0.92) * smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(0.94, 1.0, t));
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
  setFxOptions: (opts: { wall?: boolean; pillars?: boolean; arcs?: boolean; rivers?: boolean }) => void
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
  const { buildings: allBuildings, zones, trees: allTrees } = scene
  // 保留 100% 地标/公建/经开/中高楼，仅对极密集低矮村居适度抽稀，保证村镇放大依然饱满且流畅 60fps
  const buildings = allBuildings.filter((b, idx) =>
    b.kind !== 0 || b.height >= 26 || idx % 2 === 0,
  )
  const trees = allTrees.filter((_, idx) => idx % 2 === 0)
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

  // ── 构建宏观建筑 + 公园水系 + 立体微缩树阵静态 VBO（9 float / 顶点，末尾预留单栋聚焦槽位防止抽稀漏画） ──
  const FLOATS_PER_VERT = 9
  const FOCUSED_SLOT_VERTS = 90
  const bldData = new Float32Array((computeSceneVerts(buildings, zones, trees) + FOCUSED_SLOT_VERTS) * FLOATS_PER_VERT)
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
  let lastFocusedBuilding: BuildingFootprint | null = null
  let focusedSlotDirty = false

  const emitBuildingGeom = (b: BuildingFootprint, pts: [number, number][]) => {
    const first = ptr / FLOATS_PER_VERT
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
    return { first, count: ptr / FLOATS_PER_VERT - first }
  }

  const emitBuilding = (i: number) => {
    const b = buildings[i]!
    const pts: [number, number][] = [
      worldPts[i * 4]!, worldPts[i * 4 + 1]!, worldPts[i * 4 + 2]!, worldPts[i * 4 + 3]!,
    ]
    buildingRanges.set(b, emitBuildingGeom(b, pts))
  }

  // 全量静态构建（已做精简抽稀，缩放/拉伸全程一次性 60fps 绘制，彻底消除松手后迟滞补加载感）
  for (let i = 0; i < buildings.length; i++) emitBuilding(i)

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
  const totalBldVerts = ptr / FLOATS_PER_VERT
  const focusedSlotFloatStart = ptr

  // ── 预转换夏津县界外轮廓与县纪委主楼世界坐标（供 3D 光幕围栏与 3D 流光飞线复用） ──
  const borderWorldPts: [number, number][] = customCoords.lngLatsToCoords(countyOutlineLngLat) || []
  const hqWorld: [number, number] = (customCoords.lngLatsToCoords([XIAJIN_HQ_LNGLAT])?.[0]) || [0, 0]

  // ── FX 动态几何构建器（10 float / 顶点：pos3 + rgba4 + fx3） ──
  const FX_FLOATS = 10
  let fxBeacons: RiskBeaconInput[] = []
  let fxArcs: ArcTargetInput[] = []
  let fxOpts = { wall: true, pillars: true, arcs: true, rivers: true }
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

    // 1. 夏津县界低矮金属浮雕界边（fxType = 0）+ 最外围贴地柔和光圈（fxType = 4）+ 外圈红线环绕流光带（fxType = 6）
    if (fxOpts.wall && borderWorldPts.length > 2) {
      const wallH = 68
      const [wr, wg, wb, wa] = dark
        ? [0.86, 0.28, 0.30, 0.42] // 深色大屏：赤金浮雕边
        : [0.80, 0.24, 0.22, 0.34] // 真实日景：朱砂鎏金浮雕边
      const [hr, hg, hb, ha] = dark
        ? [0.86, 0.32, 0.32, 0.54] // 深色最外围赤金微光圈
        : [0.88, 0.56, 0.26, 0.50] // 日景最外围温润朱金光圈
      const [fr, fg, fb, fa] = dark
        ? [0.94, 0.32, 0.32, 0.92]
        : [0.84, 0.18, 0.20, 0.90]

      // 计算县界外法线与按真实弧长归一化的周长相位（确保流动速度全程丝滑均匀）
      const n = borderWorldPts.length
      let signedArea = 0
      const perimLens: number[] = [0]
      let totalPerim = 0
      for (let i = 0; i < n; i++) {
        const a = borderWorldPts[i]!
        const b = borderWorldPts[(i + 1) % n]!
        signedArea += a[0] * b[1] - b[0] * a[1]
        totalPerim += Math.hypot(b[0] - a[0], b[1] - a[1])
        perimLens.push(totalPerim)
      }
      const safePerim = Math.max(1, totalPerim)
      const outSign = signedArea >= 0 ? 1 : -1
      const haloW = 660
      const ribbonHalfW = 148
      const outPts: [number, number][] = new Array(n)
      const ribOutPts: [number, number][] = new Array(n)
      const ribInPts: [number, number][] = new Array(n)
      for (let i = 0; i < n; i++) {
        const prev = borderWorldPts[(i - 1 + n) % n]!
        const curr = borderWorldPts[i]!
        const next = borderWorldPts[(i + 1) % n]!
        let d1x = curr[0] - prev[0]; let d1y = curr[1] - prev[1]
        const l1 = Math.hypot(d1x, d1y) || 1; d1x /= l1; d1y /= l1
        let d2x = next[0] - curr[0]; let d2y = next[1] - curr[1]
        const l2 = Math.hypot(d2x, d2y) || 1; d2x /= l2; d2y /= l2
        let nx = (d1y + d2y) * outSign
        let ny = -(d1x + d2x) * outSign
        const nl = Math.hypot(nx, ny) || 1
        nx /= nl; ny /= nl
        outPts[i] = [curr[0] + nx * haloW, curr[1] + ny * haloW]
        ribOutPts[i] = [curr[0] + nx * ribbonHalfW, curr[1] + ny * ribbonHalfW]
        ribInPts[i] = [curr[0] - nx * ribbonHalfW, curr[1] - ny * ribbonHalfW]
      }

      for (let i = 0; i < n; i++) {
        const i2 = (i + 1) % n
        const a = borderWorldPts[i]!
        const b = borderWorldPts[i2]!
        const ao = outPts[i]!
        const bo = outPts[i2]!
        const ro0 = ribOutPts[i]!
        const ro1 = ribOutPts[i2]!
        const ri0 = ribInPts[i]!
        const ri1 = ribInPts[i2]!
        const ph0 = perimLens[i]! / safePerim
        const ph1 = perimLens[i + 1]! / safePerim

        // 低矮浮雕边墙
        pushFx(a[0], a[1], 0, wr, wg, wb, wa, 0, 0, ph0)
        pushFx(b[0], b[1], 0, wr, wg, wb, wa, 0, 0, ph1)
        pushFx(b[0], b[1], wallH, wr, wg, wb, wa, 1, 0, ph1)

        pushFx(a[0], a[1], 0, wr, wg, wb, wa, 0, 0, ph0)
        pushFx(b[0], b[1], wallH, wr, wg, wb, wa, 1, 0, ph1)
        pushFx(a[0], a[1], wallH, wr, wg, wb, wa, 1, 0, ph0)

        // 最外围向外羽化的贴地光圈带
        pushFx(a[0], a[1], 3, hr, hg, hb, ha, 0, 4, ph0)
        pushFx(b[0], b[1], 3, hr, hg, hb, ha, 0, 4, ph1)
        pushFx(bo[0], bo[1], 3, hr, hg, hb, ha, 1, 4, ph1)

        pushFx(a[0], a[1], 3, hr, hg, hb, ha, 0, 4, ph0)
        pushFx(bo[0], bo[1], 3, hr, hg, hb, ha, 1, 4, ph1)
        pushFx(ao[0], ao[1], 3, hr, hg, hb, ha, 1, 4, ph0)

        // 最外围红线专属环县朱砂流光丝带（骑跨县界中线，柔边羽化）
        pushFx(ri0[0], ri0[1], 4.5, fr, fg, fb, fa, 0, 6, ph0)
        pushFx(ro0[0], ro0[1], 4.5, fr, fg, fb, fa, 1, 6, ph0)
        pushFx(ro1[0], ro1[1], 4.5, fr, fg, fb, fa, 1, 6, ph1)

        pushFx(ri0[0], ri0[1], 4.5, fr, fg, fb, fa, 0, 6, ph0)
        pushFx(ro1[0], ro1[1], 4.5, fr, fg, fb, fa, 1, 6, ph1)
        pushFx(ri1[0], ri1[1], 4.5, fr, fg, fb, fa, 0, 6, ph1)
      }
    }

    // 1b. 县纪委监委监督中心（花园街49号）贴地双环逆向罗盘准星与双波涟漪（fxType = 7）
    if (hqWorld[0] !== 0 || hqWorld[1] !== 0) {
      const span = 260
      const [hx, hy] = hqWorld
      const [hr, hg, hb, ha] = dark ? [0.95, 0.42, 0.38, 0.90] : [0.82, 0.18, 0.22, 0.84]
      pushFx(hx - span, hy - span, 4.2, hr, hg, hb, ha, 0, 7, 0)
      pushFx(hx + span, hy - span, 4.2, hr, hg, hb, ha, 1, 7, 0)
      pushFx(hx + span, hy + span, 4.2, hr, hg, hb, ha, 1, 7, 1)

      pushFx(hx - span, hy - span, 4.2, hr, hg, hb, ha, 0, 7, 0)
      pushFx(hx + span, hy + span, 4.2, hr, hg, hb, ha, 1, 7, 1)
      pushFx(hx - span, hy + span, 4.2, hr, hg, hb, ha, 0, 7, 1)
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

    // 2b. 夏津县五大自然宣瓷青绿动态河流水系（fxType = 5，平滑样条 + 柔和流动水波）
    if (fxOpts.rivers) {
      const catmullSubdivide = (pts: [number, number][], sub = 6): [number, number][] => {
        if (pts.length < 2) return pts
        const out: [number, number][] = []
        for (let i = 0; i < pts.length - 1; i++) {
          const p0 = pts[Math.max(0, i - 1)]!
          const p1 = pts[i]!
          const p2 = pts[i + 1]!
          const p3 = pts[Math.min(pts.length - 1, i + 2)]!
          for (let s = 0; s < sub; s++) {
            const t = s / sub, t2 = t * t, t3 = t2 * t
            const x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3)
            const y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
            out.push([x, y])
          }
        }
        out.push(pts[pts.length - 1]!)
        return out
      }

      const [rr, rg, rb, ra] = dark ? [0.16, 0.62, 0.78, 0.72] : [0.30, 0.70, 0.82, 0.68]
      for (const ww of waterwaysLngLat) {
        const rawW: [number, number][] = customCoords.lngLatsToCoords(ww.points) || []
        const pts = catmullSubdivide(rawW, 5)
        if (pts.length < 2) continue
        const halfW = ww.widthM * 0.44
        let accLen = 0
        const lens: number[] = [0]
        for (let i = 1; i < pts.length; i++) {
          accLen += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1])
          lens.push(accLen)
        }
        const totalLen = Math.max(1, accLen)
        const leftPts: [number, number][] = []
        const rightPts: [number, number][] = []
        for (let i = 0; i < pts.length; i++) {
          const prev = pts[Math.max(0, i - 1)]!
          const next = pts[Math.min(pts.length - 1, i + 1)]!
          const dx = next[0] - prev[0], dy = next[1] - prev[1]
          const l = Math.hypot(dx, dy) || 1
          const nx = -dy / l, ny = dx / l
          leftPts.push([pts[i]![0] + nx * halfW, pts[i]![1] + ny * halfW])
          rightPts.push([pts[i]![0] - nx * halfW, pts[i]![1] - ny * halfW])
        }
        for (let i = 0; i < pts.length - 1; i++) {
          const u0 = (lens[i]! / totalLen) * 3.0 * ww.speed
          const u1 = (lens[i + 1]! / totalLen) * 3.0 * ww.speed
          const l0 = leftPts[i]!, r0 = rightPts[i]!, l1 = leftPts[i + 1]!, r1 = rightPts[i + 1]!
          pushFx(l0[0], l0[1], 3, rr, rg, rb, ra, u0, 5, 0)
          pushFx(r0[0], r0[1], 3, rr, rg, rb, ra, u0, 5, 1)
          pushFx(r1[0], r1[1], 3, rr, rg, rb, ra, u1, 5, 1)

          pushFx(l0[0], l0[1], 3, rr, rg, rb, ra, u0, 5, 0)
          pushFx(r1[0], r1[1], 3, rr, rg, rb, ra, u1, 5, 1)
          pushFx(l1[0], l1[1], 3, rr, rg, rb, ra, u1, 5, 0)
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
        const ribbonW = target.level === 'focus' ? 22 : Math.max(16, Math.min(34, dist * 0.0022))
        const peakZ = Math.max(140, Math.min(920, dist * 0.088))
        const [r, g, b, a] = target.level === 'focus'
          ? [0.88, 0.28, 0.24, 0.90]
          : dark
            ? [0.95, 0.81, 0.50, 0.86]
            : [0.78, 0.42, 0.18, 0.82]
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
  let uBldTimeLoc: WebGLUniformLocation | null = null
  let uWaveOriginLoc: WebGLUniformLocation | null = null
  let uWaveRadiusLoc: WebGLUniformLocation | null = null
  let uWaveActiveLoc: WebGLUniformLocation | null = null

  let fxMVP: WebGLUniformLocation | null = null
  let fxZScaleLoc: WebGLUniformLocation | null = null
  let fxTimeLoc: WebGLUniformLocation | null = null
  let fxDarkLoc: WebGLUniformLocation | null = null
  let fxZoomLoc: WebGLUniformLocation | null = null

  let animRaf = 0
  let paused = false
  let interacting = false
  let destroyed = false
  const WAVE_DURATION_MS = 1950
  const startTime = performance.now()
  let waveStartTime = startTime
  const isWaveActive = () => (performance.now() - waveStartTime) < WAVE_DURATION_MS
  const hasAnimatedFx = () =>
    fxOpts.wall ||
    fxOpts.rivers ||
    isWaveActive() ||
    (hqWorld[0] !== 0 || hqWorld[1] !== 0) ||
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

  const bindVao = (v: any) => {
    if (!glRef) return
    if (typeof glRef.bindVertexArray === 'function') glRef.bindVertexArray(v)
    else if (vaoExt) vaoExt.bindVertexArrayOES(v)
  }

  const refresh = () => {
    try { map.render?.() } catch { /* noop */ }
  }

  // 按需 ~30fps 平滑驱动流光水系、雷达扫描、县界星轨与督办飞线，拖拽缩放时自动暂停保丝滑
  const animLoop = (ts: number) => {
    if (paused || destroyed || document.hidden || interacting || !hasAnimatedFx()) { animRaf = 0; return }
    animRaf = window.requestAnimationFrame(animLoop)
    if (ts - lastAnimPush >= 33) {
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
        uBldTimeLoc = gl.getUniformLocation(bldProg, 'uTime')
        uWaveOriginLoc = gl.getUniformLocation(bldProg, 'uWaveOrigin')
        uWaveRadiusLoc = gl.getUniformLocation(bldProg, 'uWaveRadius')
        uWaveActiveLoc = gl.getUniformLocation(bldProg, 'uWaveActive')
        waveStartTime = performance.now()

        if (fxProg) {
          fxMVP = gl.getUniformLocation(fxProg, 'uMVP')
          fxZScaleLoc = gl.getUniformLocation(fxProg, 'uFxZScale')
          fxTimeLoc = gl.getUniformLocation(fxProg, 'uTime')
          fxDarkLoc = gl.getUniformLocation(fxProg, 'uDark')
          fxZoomLoc = gl.getUniformLocation(fxProg, 'uZoom')
        }

        const isWebGL2 = typeof gl.createVertexArray === 'function'
        if (!isWebGL2) vaoExt = gl.getExtension('OES_vertex_array_object')
        const prevVao = isWebGL2
          ? gl.getParameter(gl.VERTEX_ARRAY_BINDING)
          : vaoExt
            ? gl.getParameter(vaoExt.VERTEX_ARRAY_BINDING_OES)
            : null
        const prevBuf = gl.getParameter(gl.ARRAY_BUFFER_BINDING)

        // 宏观建筑 VAO/VBO（包含末尾预留的单栋聚焦槽位）
        bldVbo = gl.createBuffer()
        gl.bindBuffer(gl.ARRAY_BUFFER, bldVbo)
        gl.bufferData(gl.ARRAY_BUFFER, bldData, gl.STATIC_DRAW)
        focusedSlotDirty = false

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
      if (!gl || gl.isContextLost?.() || !bldProg || !bldVbo) return

      const mvp = customCoords.getMVPMatrix?.() || buildMvpFromCamera(customCoords.getCameraParams?.(), gl)
      if (!mvp || !Number.isFinite(mvp[0])) return

      const zoom = Number(map.getZoom?.() || 11)
      const pitch = Number(map.getPitch?.() || 0)

      // 全缩放持续稳定渲染（zoom 8..20），不再在 15.1→15.7 断崖消失，杜绝放大后乡镇建筑突然崩掉/空白
      const drawMacroBuildings = visible && totalBldVerts > 0
      const drawFocusedBuilding = visible && Boolean(focusedBuildingRange)
      const drawFx = Boolean(fxProg && fxVbo && fxVertCount > 0)
      if (!drawMacroBuildings && !drawFx && !drawFocusedBuilding) return

      // 完整快照共享 WebGL 上下文状态（Chromium 本地代理缓存读取，零 GPU 阻塞），确保高德底图道路标牌/文字/瓦片零污染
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
      const prevStencil = gl.isEnabled(gl.STENCIL_TEST)
      const prevScissor = gl.isEnabled(gl.SCISSOR_TEST)
      const prevPolyOffset = gl.isEnabled(gl.POLYGON_OFFSET_FILL)
      const prevDepthMask = gl.getParameter(gl.DEPTH_WRITEMASK)
      const prevDepthFunc = gl.getParameter(gl.DEPTH_FUNC)
      const prevClearDepth = gl.getParameter(gl.DEPTH_CLEAR_VALUE)
      const prevBlendSrcRgb = gl.getParameter(gl.BLEND_SRC_RGB)
      const prevBlendDstRgb = gl.getParameter(gl.BLEND_DST_RGB)
      const prevBlendSrcAlpha = gl.getParameter(gl.BLEND_SRC_ALPHA)
      const prevBlendDstAlpha = gl.getParameter(gl.BLEND_DST_ALPHA)
      const prevBlendEqRgb = gl.getParameter(gl.BLEND_EQUATION_RGB)
      const prevBlendEqAlpha = gl.getParameter(gl.BLEND_EQUATION_ALPHA)
      const prevColorMask = gl.getParameter(gl.COLOR_WRITEMASK)

      try {
        // 屏蔽高德前置孔洞多边形/瓦片裁剪遗留的模板与裁剪状态，确保建筑绝不被异常裁切
        gl.colorMask(true, true, true, true)
        gl.disable(gl.STENCIL_TEST)
        gl.disable(gl.SCISSOR_TEST)
        gl.disable(gl.CULL_FACE)
        gl.enable(gl.DEPTH_TEST)
        gl.depthFunc(gl.LEQUAL)
        gl.depthMask(true)
        gl.clearDepth(1.0)
        // 清理本层独立深度缓冲，彻底避免与高德底图地面平面产生缩放 Z 冲突或被底图吞没
        gl.clear(gl.DEPTH_BUFFER_BIT)

        // ── Pass 1：全缩放建筑体块 + 公园水系 + 三色树阵（100% 不透明高速通路，零混合穿帮） ──
        if (drawMacroBuildings || drawFocusedBuilding) {
          gl.disable(gl.BLEND)
          // 高度倍率从宏观 14x 连续平滑收敛至近景 1:1 真实建筑比例（zoom >= 15.8 时严格 1.0，零跳变）
          const baseScale = Math.max(1.0, Math.min(14.0, 12.0 * Math.pow(2, (11.0 - zoom) * 0.75)))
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
          gl.uniform1f(uOpacityLoc, 1.0)
          gl.uniform1fv(uTownStateLoc, townStates)
          gl.uniform1f(uHasSelLoc, hasSelection)
          gl.uniform1f(uFocusedBuildingLoc, 0)
          if (uBldTimeLoc) gl.uniform1f(uBldTimeLoc, (performance.now() - startTime) * 0.001)
          if (uWaveOriginLoc) gl.uniform2f(uWaveOriginLoc, hqWorld[0], hqWorld[1])
          const waveElapsed = performance.now() - waveStartTime
          const waveOngoing = waveElapsed >= 0 && waveElapsed < WAVE_DURATION_MS
          if (uWaveActiveLoc) gl.uniform1f(uWaveActiveLoc, waveOngoing ? 1.0 : 0.0)
          if (uWaveRadiusLoc) {
            const raw = Math.min(1, Math.max(0, waveElapsed / WAVE_DURATION_MS))
            const eased = 1 - Math.pow(1 - raw, 1.85)
            gl.uniform1f(uWaveRadiusLoc, -300 + eased * 24000)
          }

          if (drawMacroBuildings) {
            gl.drawArrays(gl.TRIANGLES, 0, totalBldVerts)
          }
          // 高亮聚焦目标楼栋（启用多边形深度偏移防 Z-fighting）
          if (drawFocusedBuilding && focusedBuildingRange) {
            if (focusedSlotDirty) {
              gl.bindBuffer(gl.ARRAY_BUFFER, bldVbo)
              gl.bufferSubData(gl.ARRAY_BUFFER, focusedSlotFloatStart * 4, bldData.subarray(focusedSlotFloatStart))
              focusedSlotDirty = false
            }
            gl.enable(gl.POLYGON_OFFSET_FILL)
            gl.polygonOffset(-2, -2)
            gl.uniform1f(uHeightScale, heightScale)
            gl.uniform1f(uOpacityLoc, 1.0)
            gl.uniform1f(uFocusedBuildingLoc, 1.0)
            gl.drawArrays(gl.TRIANGLES, focusedBuildingRange.first, focusedBuildingRange.count)
            gl.disable(gl.POLYGON_OFFSET_FILL)
          }
        }

        // ── Pass 2：最外围县界光圈、预警波纹与督办细弧（半透明层启用标准混合） ──
        if (drawFx && fxProg && fxVbo) {
          gl.enable(gl.BLEND)
          gl.blendEquation(gl.FUNC_ADD)
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
          if (fxDirty) {
            gl.bindBuffer(gl.ARRAY_BUFFER, fxVbo)
            gl.bufferData(gl.ARRAY_BUFFER, fxData, gl.DYNAMIC_DRAW)
            fxDirty = false
          }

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
          if (fxZoomLoc) gl.uniform1f(fxZoomLoc, zoom)

          gl.depthMask(false)
          gl.drawArrays(gl.TRIANGLES, 0, fxVertCount)
        }
      } catch {
        /* 忽略单帧渲染异常，并在 finally 中严格复原状态 */
      } finally {
        // 清理本层写入的深度，避免高德后续绘制的界线、地名与道路编号牌被三维楼宇深度误剔除
        gl.depthMask(true)
        gl.clearDepth(1.0)
        gl.clear(gl.DEPTH_BUFFER_BIT)
        gl.clearDepth(prevClearDepth)

        if (bldVao || fxVao) bindVao(prevVao)
        gl.bindBuffer(gl.ARRAY_BUFFER, prevBuf)
        gl.useProgram(prevProg)
        gl.depthMask(prevDepthMask)
        gl.depthFunc(prevDepthFunc)
        gl.blendEquationSeparate(prevBlendEqRgb, prevBlendEqAlpha)
        gl.blendFuncSeparate(prevBlendSrcRgb, prevBlendDstRgb, prevBlendSrcAlpha, prevBlendDstAlpha)
        if (prevColorMask && prevColorMask.length === 4) {
          gl.colorMask(prevColorMask[0], prevColorMask[1], prevColorMask[2], prevColorMask[3])
        }
        if (prevDepth) gl.enable(gl.DEPTH_TEST); else gl.disable(gl.DEPTH_TEST)
        if (prevBlend) gl.enable(gl.BLEND); else gl.disable(gl.BLEND)
        if (prevCull) gl.enable(gl.CULL_FACE); else gl.disable(gl.CULL_FACE)
        if (prevStencil) gl.enable(gl.STENCIL_TEST); else gl.disable(gl.STENCIL_TEST)
        if (prevScissor) gl.enable(gl.SCISSOR_TEST); else gl.disable(gl.SCISSOR_TEST)
        if (prevPolyOffset) gl.enable(gl.POLYGON_OFFSET_FILL); else gl.disable(gl.POLYGON_OFFSET_FILL)
      }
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
      let range = building ? buildingRanges.get(building) : undefined
      if (building && !range) {
        const pts: [number, number][] = customCoords.lngLatsToCoords(building.corners) || []
        if (pts.length === 4) {
          ptr = focusedSlotFloatStart
          range = emitBuildingGeom(building, pts)
          focusedSlotDirty = true
        }
      }
      focusedBuildingRange = range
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
    setFxOptions(opts: { wall?: boolean; pillars?: boolean; arcs?: boolean; rivers?: boolean }) {
      const next = { ...fxOpts, ...opts }
      if (
        next.wall === fxOpts.wall &&
        next.pillars === fxOpts.pillars &&
        next.arcs === fxOpts.arcs &&
        next.rivers === fxOpts.rivers
      ) return
      fxOpts = next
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
