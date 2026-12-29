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
import { getRealXiajinBuildings } from '@/mock/xiajin-real-buildings'
import {
  xiajinDynamicLandscapes,
  parkStreams,
  parkBridges,
  parkPavilions,
  parkDecks,
  parkPaths,
  buildParkTreeGroves,
  type ParkBridgeSpec,
  type ParkPavilionSpec,
  type ParkDeckSpec,
} from '@/mock/xiajin-landscapes'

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

// ── Shader 1：宏观三维楼宇白模 + 真实园林景观（真树树干/圆冠 + 石拱小桥 + 中式凉亭 + 亲水栈道 + 青石步道） ──
const BLD_VERT_SRC = `
  precision highp float;
  attribute vec3 aPos;
  attribute vec3 aNorm;
  attribute vec3 aMeta; // x: heightRatio(0..1), y: matKind(0..16), z: townIndex(-1..14)

  uniform mat4 uMVP;
  uniform float uHeightScale;
  uniform float uParkHeightScale;
  uniform float uTownState[15];
  uniform float uTime;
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
  varying float vTreeWind;

  float getTownState(int idx) {
    for (int i = 0; i < 15; i++) {
      if (i == idx) return uTownState[i];
    }
    return 0.0;
  }

  void main() {
    float kindF = floor(aMeta.y + 0.5);
    float zScale = kindF >= 4.5 ? uParkHeightScale : uHeightScale;
    float z = aPos.z * zScale;
    float posX = aPos.x;
    float posY = aPos.y;
    float wDist = length(aPos.xy - uWaveOrigin);
    vWaveDist = wDist;
    vTreeWind = 0.5;
    if (uWaveActive > 0.5) {
      // 城市建筑随晨光扫楼波自花园街49号向外柔和苏醒，公园小桥/凉亭/步道保持沉稳落地
      if (kindF < 4.5) {
        float passed = 1.0 - smoothstep(uWaveRadius - 680.0, uWaveRadius + 160.0, wDist);
        z *= mix(0.28, 1.0, passed);
      }
    }
    // 真实 3D 树冠（kind 7/8/9/14）随微风自然轻柔摇曳，树干(10)与桥梁/凉亭/步道稳固不动
    bool isTreeCrown = (kindF >= 6.5 && kindF <= 9.5) || (kindF >= 13.5 && kindF <= 14.5);
    if (isTreeCrown) {
      float swayMask = smoothstep(0.08, 1.0, aMeta.x);
      float gust = sin(uTime * 1.75 + aPos.x * 0.018 + aPos.y * 0.014)
                 + 0.42 * sin(uTime * 3.05 - aPos.x * 0.032 + aPos.y * 0.025);
      float swayAmp = swayMask * 1.15;
      posX += gust * swayAmp;
      posY += cos(uTime * 1.45 + aPos.x * 0.021 - aPos.y * 0.017) * swayAmp * 0.55;
      vTreeWind = 0.5 + 0.5 * clamp(gust * 0.68, -1.0, 1.0);
    }
    int tIdx = int(aMeta.z + 0.5);
    vNorm = aNorm;
    vMeta = aMeta;
    vWorldZ = aPos.z;
    vWorldXY = vec2(posX, posY);
    vTownState = tIdx >= 0 ? getTownState(tIdx) : 0.0;
    vBldTint = fract(sin(dot(floor(aPos.xy * 0.012), vec2(12.9898, 78.233))) * 43758.5453);
    gl_Position = uMVP * vec4(posX, posY, z, 1.0);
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
  varying float vTreeWind;

  uniform float uDark;
  uniform float uFogAmount;
  uniform float uOpacity;
  uniform float uHasSelection;
  uniform float uFocusedBuilding;
  uniform float uTime;
  uniform float uWaveRadius;
  uniform float uWaveActive;
  uniform float uZoom;

  void main() {
    float hRatio = vMeta.x;
    int kind = int(vMeta.y + 0.5);
    bool isDark = uDark > 0.5;
    vec3 norm = vNorm;

    float tState = vTownState;
    bool isRoof = norm.z > 0.65;
    bool isSlope = norm.z > 0.15 && norm.z <= 0.65;

    // ── 真实园林景观构件与摇曳树阵（kind 5..16） ──
    if (kind >= 5) {
      vec3 lCol;
      float sunLight = clamp(0.50 + 0.30 * norm.x - 0.20 * norm.y + 0.36 * norm.z, 0.22, 1.0);
      if (kind == 5) {
        vec3 gA = isDark ? vec3(0.10, 0.23, 0.18) : vec3(0.40, 0.66, 0.38);
        vec3 gB = isDark ? vec3(0.14, 0.29, 0.22) : vec3(0.50, 0.74, 0.44);
        lCol = mix(gA, gB, vBldTint) * mix(0.84, 1.0, norm.z);
      } else if (kind == 6) {
        vec3 wBase = isDark ? vec3(0.06, 0.24, 0.42) : vec3(0.20, 0.56, 0.72);
        vec3 wHi = isDark ? vec3(0.24, 0.64, 0.82) : vec3(0.62, 0.86, 0.94);
        lCol = mix(wBase, wHi, sunLight * 0.48);
      } else if (kind == 7) {
        // 苍松翠柏树冠（深邃常绿，下暗上明，带微风日光轻闪）
        vec3 sh = isDark ? vec3(0.09, 0.24, 0.17) : vec3(0.16, 0.40, 0.22);
        vec3 hi = isDark ? vec3(0.24, 0.50, 0.34) : vec3(0.36, 0.64, 0.36);
        float crownAO = mix(0.76, 1.05, clamp(hRatio, 0.0, 1.0));
        lCol = mix(sh, hi, clamp(sunLight + (vTreeWind - 0.5) * 0.20, 0.0, 1.0)) * crownAO;
      } else if (kind == 8) {
        // 垂柳/香樟嫩绿树冠
        vec3 sh = isDark ? vec3(0.14, 0.33, 0.21) : vec3(0.28, 0.54, 0.28);
        vec3 hi = isDark ? vec3(0.34, 0.62, 0.40) : vec3(0.54, 0.78, 0.42);
        float crownAO = mix(0.78, 1.06, clamp(hRatio, 0.0, 1.0));
        lCol = mix(sh, hi, clamp(sunLight + (vTreeWind - 0.5) * 0.22, 0.0, 1.0)) * crownAO;
      } else if (kind == 9) {
        // 温暖金黄银杏树冠
        vec3 sh = isDark ? vec3(0.42, 0.34, 0.14) : vec3(0.68, 0.52, 0.20);
        vec3 hi = isDark ? vec3(0.78, 0.64, 0.28) : vec3(0.92, 0.78, 0.36);
        float crownAO = mix(0.80, 1.05, clamp(hRatio, 0.0, 1.0));
        lCol = mix(sh, hi, clamp(sunLight + (vTreeWind - 0.5) * 0.20, 0.0, 1.0)) * crownAO;
      } else if (kind == 10) {
        // 真实木质树干（棕褐树皮带底阴影）
        vec3 barkSh = isDark ? vec3(0.18, 0.13, 0.09) : vec3(0.32, 0.22, 0.14);
        vec3 barkHi = isDark ? vec3(0.30, 0.22, 0.15) : vec3(0.48, 0.35, 0.23);
        lCol = mix(barkSh, barkHi, sunLight) * mix(0.74, 1.0, clamp(hRatio, 0.0, 1.0));
      } else if (kind == 11) {
        // 公园青石步道 / 湖岸青石驳岸 / 凉亭基座
        vec3 stSh = isDark ? vec3(0.24, 0.28, 0.35) : vec3(0.70, 0.68, 0.64);
        vec3 stHi = isDark ? vec3(0.38, 0.44, 0.52) : vec3(0.87, 0.85, 0.80);
        float paver = 0.94 + 0.06 * sin(vWorldXY.x * 0.65) * cos(vWorldXY.y * 0.65);
        lCol = mix(stSh, stHi, sunLight) * paver;
      } else if (kind == 12) {
        // 石拱桥桥面与青石桥墩（暖白花岗岩）
        vec3 brSh = isDark ? vec3(0.32, 0.35, 0.42) : vec3(0.74, 0.70, 0.64);
        vec3 brHi = isDark ? vec3(0.56, 0.60, 0.68) : vec3(0.94, 0.91, 0.86);
        lCol = mix(brSh, brHi, sunLight);
      } else if (kind == 13) {
        // 亲水木栈道与石桥护栏（原木/暖汉白玉质感）
        vec3 wdSh = isDark ? vec3(0.36, 0.26, 0.18) : vec3(0.62, 0.45, 0.29);
        vec3 wdHi = isDark ? vec3(0.64, 0.48, 0.32) : vec3(0.84, 0.67, 0.46);
        float plank = 0.94 + 0.06 * sin((vWorldXY.x + vWorldXY.y) * 1.1);
        lCol = mix(wdSh, wdHi, sunLight) * plank;
      } else if (kind == 14) {
        // 公园观赏春樱/桃花树冠（柔粉玉白点缀）
        vec3 flSh = isDark ? vec3(0.46, 0.30, 0.38) : vec3(0.82, 0.62, 0.68);
        vec3 flHi = isDark ? vec3(0.76, 0.56, 0.66) : vec3(0.98, 0.88, 0.90);
        lCol = mix(flSh, flHi, clamp(sunLight + (vTreeWind - 0.5) * 0.18, 0.0, 1.0));
      } else if (kind == 15) {
        // 中式凉亭朱红漆柱
        vec3 colSh = isDark ? vec3(0.44, 0.12, 0.13) : vec3(0.58, 0.14, 0.15);
        vec3 colHi = isDark ? vec3(0.78, 0.24, 0.24) : vec3(0.84, 0.22, 0.22);
        lCol = mix(colSh, colHi, sunLight);
      } else {
        // 凉亭重檐黛青琉璃亭顶（檐口微带鎏金点缀）
        vec3 rfSh = isDark ? vec3(0.14, 0.22, 0.32) : vec3(0.24, 0.33, 0.42);
        vec3 rfHi = isDark ? vec3(0.28, 0.42, 0.56) : vec3(0.42, 0.53, 0.64);
        lCol = mix(rfSh, rfHi, sunLight);
        if (hRatio > 0.92) lCol = mix(lCol, vec3(0.95, 0.80, 0.42), 0.82);
      }
      if (uFogAmount > 0.01) {
        vec3 fogColor = isDark ? vec3(0.12, 0.18, 0.28) : vec3(0.88, 0.91, 0.93);
        lCol = mix(lCol, fogColor, uFogAmount * 0.30);
      }
      gl_FragColor = vec4(lCol, uOpacity);
      return;
    }

    // ── 高级建筑数字孪生光照与多材质渲染（三点冷暖光 + 玻璃幕墙天空倒影 + 分层檐口 + 接地接触阴影） ──
    vec3 sunDir = normalize(vec3(0.62, -0.44, 0.65));
    float sunDot = clamp(dot(normalize(norm), sunDir), 0.0, 1.0);
    float sideTone = clamp(0.32 + 0.68 * sunDot, 0.0, 1.0);
    float ao = mix(0.58, 1.0, smoothstep(0.0, 0.34, clamp(hRatio, 0.0, 1.0)));
    float bldTint = vBldTint;

    // 真实 1:1 建筑楼层结构板与立面玻璃窗格（精确对齐单层 3.85 Mercator 单位，沿墙面切向均匀排布，随缩放抗锯齿显现）
    float winDetail = smoothstep(13.8, 15.6, uZoom);
    vec2 wallTan = vec2(-norm.y, norm.x);
    float wallU = dot(vWorldXY, wallTan);
    float floorCoord = vWorldZ / 3.85;
    float floorIdx = floor(floorCoord);
    float floorPhase = fract(floorCoord);
    float bayCoord = wallU / 3.35;
    float bayIdx = floor(bayCoord);
    float bayPhase = fract(bayCoord);

    // 清晰可数的楼层水平分缝与结构楼板带（每层顶部略带檐口微阴影，底层为通透大堂/底商）
    bool isGroundFloor = vWorldZ < 3.85;
    float paneY = isGroundFloor
      ? (smoothstep(0.08, 0.16, floorPhase) * (1.0 - smoothstep(0.76, 0.86, floorPhase)))
      : (smoothstep(0.22, 0.30, floorPhase) * (1.0 - smoothstep(0.78, 0.86, floorPhase)));
    float paneX = smoothstep(0.08, 0.18, bayPhase) * (1.0 - smoothstep(0.80, 0.90, bayPhase));
    float floorCrease = smoothstep(0.83, 0.90, floorPhase) * (1.0 - smoothstep(0.92, 0.98, floorPhase));
    float windowMask = paneY * paneX * winDetail * (1.0 - smoothstep(0.94, 0.985, hRatio));

    vec3 roofCol;
    vec3 wallSun;
    vec3 wallShade;
    vec3 glassCol;
    vec3 trimCol;

    if (isDark) {
      // 深色夜空统一清朗冰蓝建筑群：与高德真实 AMap.Buildings 暗夜着色一致，干净利落无杂斑
      float toneShift = (bldTint - 0.5) * 0.06;
      roofCol = vec3(0.22 + toneShift, 0.34 + toneShift, 0.48 + toneShift);
      wallSun = vec3(0.20 + toneShift, 0.31 + toneShift, 0.45 + toneShift);
      wallShade = vec3(0.11, 0.19, 0.30);
      glassCol = vec3(0.14, 0.25, 0.38);
      trimCol = vec3(0.56, 0.74, 0.88);

      if (kind == 1) {
        roofCol = vec3(0.27, 0.42, 0.58);
        wallSun = vec3(0.24, 0.38, 0.54);
        wallShade = vec3(0.13, 0.23, 0.36);
        glassCol = vec3(0.18, 0.32, 0.48);
        trimCol = vec3(0.70, 0.84, 0.96);
      } else if (kind == 2) {
        // 省级经开区：柔和暗青瓷微辨识
        roofCol = vec3(0.19, 0.38, 0.38);
        wallSun = vec3(0.17, 0.34, 0.35);
        wallShade = vec3(0.10, 0.22, 0.24);
        glassCol = vec3(0.13, 0.28, 0.30);
        trimCol = vec3(0.52, 0.78, 0.76);
      } else if (kind == 3) {
        // 县纪委监委监督中心（花园街49号）：庄重朱砂顶 + 暖玉石立面 + 鎏金檐线
        roofCol = vec3(0.80, 0.22, 0.25);
        wallSun = vec3(0.54, 0.46, 0.40);
        wallShade = vec3(0.28, 0.23, 0.21);
        glassCol = vec3(0.22, 0.20, 0.20);
        trimCol = vec3(0.98, 0.84, 0.48);
      } else if (kind == 4) {
        roofCol = vec3(0.25, 0.38, 0.52);
        wallSun = vec3(0.23, 0.35, 0.48);
        wallShade = vec3(0.12, 0.21, 0.33);
        glassCol = vec3(0.16, 0.28, 0.42);
        trimCol = vec3(0.66, 0.80, 0.92);
      }
    } else {
      // 日景统一高级雾蓝瓷白建筑材质：严格对齐高德 1:1 真实 AMap.Buildings（#DCEAF4 屋面 / #9CB6CC 背阴），绝无荧光杂色与拼贴感
      float toneShift = (bldTint - 0.5) * 0.045;
      roofCol = vec3(0.86 + toneShift, 0.92 + toneShift * 0.8, 0.96);
      wallSun = vec3(0.94 + toneShift * 0.4, 0.97 + toneShift * 0.3, 0.99);
      wallShade = vec3(0.61 + toneShift * 0.6, 0.71 + toneShift * 0.5, 0.80);
      glassCol = vec3(0.54, 0.66, 0.77);
      trimCol = vec3(0.97, 0.99, 1.00);

      if (kind == 1) {
        // 商办核心高楼：清冽浅冰蓝建筑玻璃质感
        roofCol = vec3(0.80, 0.89, 0.95);
        wallSun = vec3(0.91, 0.96, 0.99);
        wallShade = vec3(0.56, 0.68, 0.79);
        glassCol = vec3(0.49, 0.64, 0.77);
        trimCol = vec3(0.96, 0.99, 1.00);
      } else if (kind == 2) {
        // 省级经开区：低饱和清雅浅青瓷白（与浅冰蓝自然和谐，绝不刺眼）
        roofCol = vec3(0.82, 0.91, 0.89);
        wallSun = vec3(0.93, 0.97, 0.96);
        wallShade = vec3(0.59, 0.73, 0.71);
        glassCol = vec3(0.52, 0.68, 0.66);
        trimCol = vec3(0.95, 0.99, 0.98);
      } else if (kind == 3) {
        // 县纪委监委监督中心（花园街49号）：庄重朱砂琉璃顶 + 温润玉白立面 + 24K 雅金檐线
        roofCol = vec3(0.76, 0.19, 0.22);
        wallSun = vec3(0.97, 0.95, 0.91);
        wallShade = vec3(0.71, 0.67, 0.63);
        glassCol = vec3(0.48, 0.54, 0.60);
        trimCol = vec3(0.96, 0.82, 0.46);
      } else if (kind == 4) {
        // 市民中心 / 学校 / 政务公建：端庄浅雾蓝屋顶 + 洁净玉白石材立面
        roofCol = vec3(0.80, 0.88, 0.94);
        wallSun = vec3(0.95, 0.97, 0.99);
        wallShade = vec3(0.60, 0.70, 0.79);
        glassCol = vec3(0.52, 0.64, 0.75);
        trimCol = vec3(0.97, 0.99, 1.00);
      }
    }

    vec3 col;
    if (isRoof) {
      // 纯净哑光建筑屋面（仅极克制日光微渐变，彻底告别斑驳杂纹）
      float skySheen = clamp(0.5 + 0.5 * sin((vWorldXY.x - vWorldXY.y) * 0.012), 0.0, 1.0);
      col = mix(roofCol * 0.97, mix(roofCol, trimCol, 0.16), skySheen);
    } else if (isSlope) {
      col = mix(wallShade, roofCol, clamp(0.45 + 0.42 * sunDot + 0.18 * norm.z, 0.0, 1.0));
    } else {
      // 利落建筑体块明暗 + 清晰可数的 1:1 真实楼层结构带与玻璃窗格
      vec3 wallBase = mix(wallShade, wallSun, clamp(sideTone * 0.82 + pow(clamp(hRatio, 0.0, 1.0), 0.75) * 0.18, 0.0, 1.0));
      float skyGrad = smoothstep(0.10, 0.95, hRatio);
      vec3 skyRef = isDark ? vec3(0.30, 0.48, 0.68) : vec3(0.72, 0.84, 0.94);
      vec3 paneColor = mix(glassCol * (isDark ? 0.92 : 0.82), skyRef, skyGrad * 0.36 + sideTone * 0.22);
      float glassStrength = isDark
        ? (kind == 1 ? 0.62 : 0.50)
        : (kind == 1 ? 0.56 : (kind == 3 ? 0.50 : 0.44));
      vec3 wallWithWin = mix(wallBase, paneColor, windowMask * glassStrength);
      // 楼层水平结构分缝微阴影，近景可一眼数清真实楼层数
      wallWithWin *= 1.0 - floorCrease * winDetail * (isDark ? 0.26 : 0.16);
      // 底层商业/门厅微压深接地阴影
      float podiumBand = 1.0 - smoothstep(0.0, 3.85, vWorldZ);
      wallWithWin = mix(wallWithWin, wallShade * 0.86, podiumBand * 0.22 * winDetail);
      col = wallWithWin * mix(0.78, 1.0, ao);

      // 纤细洁净屋顶女儿墙亮边
      if (hRatio > 0.94) {
        float rim = smoothstep(0.94, 1.0, hRatio);
        float hqBreath = kind == 3 ? (0.82 + 0.18 * sin(uTime * 2.0)) : 1.0;
        col = mix(col, trimCol * hqBreath, rim * (kind == 3 ? 0.88 : 0.62));
      }
      // 夜景有机错落暖金/冷白窗灯（按真实楼层与开间编号独立点亮）
      if (isDark && windowMask > 0.30) {
        vec2 cellId = vec2(bayIdx, floorIdx);
        float rnd = fract(sin(dot(cellId, vec2(127.1, 311.7))) * 43758.5453);
        float lit = step(0.54, rnd);
        vec3 winLight = kind == 2 ? vec3(0.68, 0.92, 0.88) : mix(vec3(0.98, 0.86, 0.58), vec3(0.88, 0.95, 1.0), fract(rnd * 7.3));
        col += winLight * lit * windowMask * 0.38;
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
      vec3 fogColor = isDark ? vec3(0.11, 0.20, 0.24) : vec3(0.90, 0.95, 0.95);
      col = mix(col, fogColor, uFogAmount * mix(0.42, 0.18, clamp(hRatio, 0.0, 1.0)));
    }

    if (uFocusedBuilding > 0.5) {
      vec3 fCol = isRoof ? vec3(0.76, 0.20, 0.23) : mix(col, vec3(0.92, 0.80, 0.54), hRatio > 0.86 ? 0.72 : 0.20);
      col = mix(col, fCol, isRoof ? 0.86 : 0.64);
    }
    // 选中特定镇街时，其余镇街柔和退晕降饱和度，保持 100% 不透明以杜绝深度穿帮
    if (uHasSelection > 0.5 && tState < 1.5 && uFocusedBuilding < 0.5) {
      vec3 muted = isDark ? vec3(0.12, 0.19, 0.22) : vec3(0.84, 0.89, 0.88);
      col = mix(col, muted, 0.38);
    }
    gl_FragColor = vec4(col, uOpacity);
  }
`

// ── Shader 2：指挥大屏 3D 特效着色器（县界光幕 / 脉冲波纹 / 督办飞线 / 动态河流 / 风浪草地公园 / 波光湿地湖泊） ──
const FX_VERT_SRC = `
  precision highp float;
  attribute vec3 aPos;
  attribute vec4 aColor;
  attribute vec3 aFx; // x: u/vProgress(0..1), y: type(0=wall,2=ring,3=arc,4=halo,5=river,6=ribbon,7=hq,8=grass/park,9=lake), z: phase/extra

  uniform mat4 uMVP;
  uniform float uFxZScale;

  varying vec4 vColor;
  varying vec3 vFx;
  varying vec2 vWorldXY;

  void main() {
    float fxF = floor(aFx.y + 0.5);
    // 贴地公园草坪/湖泊/河流保持精准地表标高，确保 3D 石拱桥、青石驳岸、凉亭与真树全缩放稳立在水面之上
    bool groundFlat = (fxF > 4.5 && fxF < 5.5) || (fxF > 7.5 && fxF < 9.5);
    float z = groundFlat ? aPos.z : (aPos.z * uFxZScale);
    vColor = aColor;
    vFx = aFx;
    vWorldXY = aPos.xy;
    gl_Position = uMVP * vec4(aPos.x, aPos.y, z, 1.0);
  }
`

const FX_FRAG_SRC = `
  precision highp float;
  varying vec4 vColor;
  varying vec3 vFx;
  varying vec2 vWorldXY;

  uniform float uTime;
  uniform float uDark;
  uniform float uZoom;

  // 抗大坐标精度丢失的连续 2D 值噪声（用于构建自然非周期活水波群与微涡）
  float wHash(vec2 p) {
    vec2 q = mod(p, 289.0);
    return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453);
  }

  float wNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = wHash(i);
    float b = wHash(i + vec2(1.0, 0.0));
    float c = wHash(i + vec2(0.0, 1.0));
    float d = wHash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  // 三层顺流平流 + 域扭曲有机水面高度场（沿 +x 流向推进，波纹自然拉伸、分叉、汇合与消长）
  float waterOctaves(vec2 p, float tm) {
    vec2 warp = vec2(
      wNoise(p * 0.58 - vec2(tm * 0.42, tm * 0.08)),
      wNoise(p * 0.58 + vec2(4.7, 1.9) - vec2(tm * 0.34, -tm * 0.10))
    );
    vec2 wp = p + (warp - 0.5) * 1.05;
    float h1 = wNoise(vec2(wp.x * 0.85 - tm * 0.92, wp.y * 2.35 + sin(wp.x * 0.55 - tm * 0.38) * 0.30));
    float h2 = wNoise(vec2(wp.x * 1.65 + wp.y * 0.65 - tm * 1.42, wp.y * 3.15 - wp.x * 0.38 + tm * 0.24));
    float h3 = wNoise(vec2(wp.x * 3.40 - wp.y * 0.95 - tm * 2.05, wp.y * 4.80 + wp.x * 0.55 - tm * 0.36));
    return h1 * 0.54 + h2 * 0.31 + h3 * 0.15;
  }

  // 双尺度世界米制融合高度场（缩放时零滑移，宏观展大江丝浪、近景显细腻毛细碎波）
  float sampleWaterHeight(vec2 flowMeters, float velProfile, float tm, float detailWeight) {
    vec2 pMacro = flowMeters * 0.0095 - vec2(tm * 0.26 * velProfile, 0.0);
    float hMacro = waterOctaves(pMacro, tm * 0.82);
    if (detailWeight < 0.01) return hMacro;
    vec2 pDetail = flowMeters * 0.056 - vec2(tm * 0.68 * velProfile, 0.0);
    float hDetail = waterOctaves(pDetail, tm * 1.02);
    return mix(hMacro, hMacro * 0.40 + hDetail * 0.60, detailWeight);
  }

  // 真实物理光影与流速场水体着色（河流 fxType=5 与全县湖泊/水库 fxType=9 共用）
  vec3 shadeRealisticWater(vec2 flowMeters, float depthFactor, float tm, float darkMode, float zoomVal) {
    float detailWeight = smoothstep(12.2, 16.0, zoomVal);
    // 抛物线自然流速剖面：中心深槽流速快、浅岸流速缓，自然拖出前凸水流纹路
    float velProfile = 0.56 + 0.44 * depthFactor;

    // 中央有限差分求真实三维水面法线（产生立体波面明暗与阳光碎波高光）
    float epsM = mix(8.5, 1.45, detailWeight);
    float hC = sampleWaterHeight(flowMeters, velProfile, tm, detailWeight);
    float hX = sampleWaterHeight(flowMeters + vec2(epsM, 0.0), velProfile, tm, detailWeight);
    float hY = sampleWaterHeight(flowMeters + vec2(0.0, epsM), velProfile, tm, detailWeight);
    float slopeGain = mix(2.35, 3.35, detailWeight);
    vec3 N = normalize(vec3((hC - hX) * slopeGain, (hC - hY) * slopeGain, 1.0));

    // 自然日光、视角与菲涅耳天空倒影
    vec3 sunDir = normalize(vec3(0.54, -0.36, 0.76));
    vec3 viewDir = normalize(vec3(0.0, -0.58, 0.81));
    vec3 halfVec = normalize(sunDir + viewDir);
    float diff = clamp(dot(N, sunDir), 0.0, 1.0);
    float specBroad = pow(max(0.0, dot(N, halfVec)), 12.0);
    float specGlint = pow(max(0.0, dot(N, halfVec)), 48.0);
    float fresnel = pow(1.0 - clamp(dot(N, viewDir), 0.0, 1.0), 2.5);

    // 顺流微丝流纹（双固定世界米制频段混合，缩放时零滑移，肉眼一眼捕捉清澈水流方向）
    vec2 streakMacro = vec2(
      flowMeters.x * 0.0075 - tm * (0.90 + 0.45 * velProfile),
      flowMeters.y * 0.024 + (hC - 0.5) * 1.35
    );
    float filMacro = smoothstep(0.60, 0.88, wNoise(streakMacro));
    float filDetail = filMacro;
    if (detailWeight > 0.01) {
      vec2 streakDetail = vec2(
        flowMeters.x * 0.036 - tm * (1.20 + 0.60 * velProfile),
        flowMeters.y * 0.115 + (hC - 0.5) * 1.45
      );
      filDetail = smoothstep(0.60, 0.88, wNoise(streakDetail));
    }
    float filament = mix(filMacro, filDetail, detailWeight) * (0.45 + 0.55 * depthFactor);

    // 真实自然河湖水色（浅滩澄澈青玉、深槽沉静碧蓝、波峰映淡天光与碎银阳光）
    vec3 shallowCol = darkMode > 0.5 ? vec3(0.11, 0.35, 0.48) : vec3(0.35, 0.67, 0.77);
    vec3 deepCol    = darkMode > 0.5 ? vec3(0.05, 0.21, 0.37) : vec3(0.16, 0.47, 0.66);
    vec3 skyReflect = darkMode > 0.5 ? vec3(0.28, 0.56, 0.76) : vec3(0.76, 0.90, 0.98);
    vec3 glintCol   = darkMode > 0.5 ? vec3(0.70, 0.93, 1.00) : vec3(0.97, 0.99, 1.00);

    vec3 waterCol = mix(shallowCol, deepCol, clamp(0.24 + 0.64 * depthFactor + (0.5 - hC) * 0.24, 0.0, 1.0));
    waterCol *= (0.85 + 0.26 * diff);
    waterCol = mix(waterCol, skyReflect, clamp(fresnel * 0.52 + specBroad * 0.30 + filament * 0.24, 0.0, 0.76));
    waterCol = mix(waterCol, glintCol, clamp(specGlint * (darkMode > 0.5 ? 0.68 : 0.82) + filament * specBroad * 0.28, 0.0, 0.92));

    // 极靠岸微澜浅沫（模拟水流轻拍堤岸的自然边缘细节）
    float shoreBand = smoothstep(0.30, 0.05, depthFactor) * smoothstep(0.0, 0.06, depthFactor);
    waterCol = mix(waterCol, glintCol, smoothstep(0.56, 0.80, hC) * shoreBand * 0.22);
    return waterCol;
  }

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
      // 真实世界米制河道活水：按真实顺流/横截米制坐标 + 抛物线中心增速 + 实时法线光影与碎波反光
      float halfW = max(8.0, vColor.r);
      float speedMul = max(0.5, vColor.g);
      float across = clamp(phase, 0.0, 1.0);
      float bankSoft = smoothstep(0.0, 0.24, across) * smoothstep(1.0, 0.76, across);
      float depthFactor = sin(across * 3.14159);
      vec2 flowMeters = vec2(t, (across - 0.5) * 2.0 * halfW);
      col = shadeRealisticWater(flowMeters, depthFactor, uTime * speedMul, uDark, uZoom);
      alpha = alpha * bankSoft * (0.78 + 0.20 * depthFactor);
    } else if (fxType == 8) {
      // 真实地图透叠动态草浪（柔和羽化，让高德真实公园小径与广场清晰透出，仅赋予流动生机）
      float edgeFade = 1.0 - smoothstep(0.58, 1.0, clamp(t, 0.0, 1.0));
      float wind1 = 0.5 + 0.5 * sin(vWorldXY.x * 0.022 + vWorldXY.y * 0.017 - uTime * 1.95);
      float wind2 = 0.5 + 0.5 * sin(vWorldXY.x * 0.048 - vWorldXY.y * 0.034 - uTime * 2.65 + wind1 * 1.2);
      float waveCrest = smoothstep(0.42, 0.92, wind1 * 0.65 + wind2 * 0.35);
      float tuft = 0.5 + 0.5 * sin(vWorldXY.x * 0.12) * cos(vWorldXY.y * 0.12);

      vec3 deepGrass = uDark > 0.5 ? vec3(0.08, 0.24, 0.18) : vec3(0.28, 0.56, 0.30);
      vec3 midGrass = uDark > 0.5 ? vec3(0.14, 0.36, 0.25) : vec3(0.40, 0.68, 0.37);
      vec3 breezeTint = uDark > 0.5 ? vec3(0.24, 0.52, 0.36) : vec3(0.54, 0.78, 0.44);
      col = mix(deepGrass, midGrass, 0.40 + 0.45 * tuft);
      col = mix(col, breezeTint, waveCrest * 0.44);
      alpha = alpha * edgeFade * (0.80 + 0.20 * waveCrest);
    } else if (fxType == 9) {
      // 真实湖泊/水库与河流共用同一套物理活水着色器：风致顺流波群 + 实时法线碎波反光 + 利落均匀弯曲贴岸
      float radial = clamp(t, 0.0, 1.0);
      float bankSoft = 1.0 - smoothstep(0.78, 1.0, radial);
      float depthFactor = 1.0 - smoothstep(0.10, 0.98, radial);
      vec2 flowDir = vec2(0.94, 0.34);
      vec2 crossDir = vec2(-0.34, 0.94);
      vec2 flowMeters = vec2(dot(vWorldXY, flowDir), dot(vWorldXY, crossDir));
      col = shadeRealisticWater(flowMeters, depthFactor, uTime * 0.85, uDark, uZoom);
      alpha = alpha * bankSoft * (0.82 + 0.16 * depthFactor);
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
  /** 底层 WebGL 图层（zIndex: 18，位于 AMap.Buildings 之下：水系、湖泊、公园、县界光圈、宏观轮廓楼群） */
  layer: any
  /** 顶层 WebGL 图层（zIndex: 30，位于 AMap.Buildings 之上：1:1 跨河桥/凉亭/栈道/公园真树、聚焦红楼、县界立体边与督办飞线） */
  overlayLayer?: any
  setAppearance: (dark: boolean, fogAmount?: number) => void
  setVisible: (v: boolean) => void
  setFocusedBuilding: (building: BuildingFootprint | null) => void
  setFxOptions: (opts: { wall?: boolean; pillars?: boolean; arcs?: boolean; rivers?: boolean }) => void
  setDynamicFx: (beacons: RiskBeaconInput[], arcs: ArcTargetInput[]) => void
  setTownStates: (selectedId: string, highIds: Set<string>) => void
  sync: (dark: boolean, fogAmount: number, selectedId: string, highIds: Set<string>, visible: boolean, showMacroBuildings?: boolean) => void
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

/** 2D 简单多边形耳切三角剖分（严格支持凹形水库与 L 型森林，杜绝质心扇形自交与越界折边） */
function earcut2D(ring: [number, number][]): [number, number, number][] {
  const n = ring.length
  if (n < 3) return []
  let area2 = 0
  for (let i = 0; i < n; i++) {
    const a = ring[i]!, b = ring[(i + 1) % n]!
    area2 += a[0] * b[1] - b[0] * a[1]
  }
  const idx = Array.from({ length: n }, (_, i) => (area2 >= 0 ? i : n - 1 - i))
  const cross = (a: [number, number], b: [number, number], c: [number, number]) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  const ptInTri = (p: [number, number], a: [number, number], b: [number, number], c: [number, number]) => {
    const c1 = cross(a, b, p), c2 = cross(b, c, p), c3 = cross(c, a, p)
    return c1 >= -1e-6 && c2 >= -1e-6 && c3 >= -1e-6
  }
  const tris: [number, number, number][] = []
  let guard = n * n * 2
  while (idx.length > 3 && guard-- > 0) {
    let clipped = false
    const m = idx.length
    for (let i = 0; i < m; i++) {
      const i0 = idx[(i - 1 + m) % m]!, i1 = idx[i]!, i2 = idx[(i + 1) % m]!
      const a = ring[i0]!, b = ring[i1]!, c = ring[i2]!
      if (cross(a, b, c) <= 1e-6) continue
      let hasInside = false
      for (let j = 0; j < m; j++) {
        const k = idx[j]!
        if (k === i0 || k === i1 || k === i2) continue
        if (ptInTri(ring[k]!, a, b, c)) { hasInside = true; break }
      }
      if (hasInside) continue
      tris.push([i0, i1, i2])
      idx.splice(i, 1)
      clipped = true
      break
    }
    if (!clipped) break
  }
  if (idx.length === 3) tris.push([idx[0]!, idx[1]!, idx[2]!])
  return tris
}

function pointToPolyEdgeDist(pt: [number, number], poly: [number, number][]): number {
  let best = Infinity
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!
    const dx = b[0] - a[0], dy = b[1] - a[1]
    const l2 = dx * dx + dy * dy
    const t = l2 > 1e-6 ? Math.max(0, Math.min(1, ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / l2)) : 0
    const d = Math.hypot(pt[0] - (a[0] + dx * t), pt[1] - (a[1] + dy * t))
    if (d < best) best = d
  }
  return best
}

function computeBuildingVerts(buildings: BuildingFootprint[], zones: LandscapeZone[]): number {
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
  const parkTrees = buildParkTreeGroves()
  const townIdxMap = new Map<string, number>(towns.map((t, i) => [t.id, i]))

  const flatLngLats: [number, number][] = []
  for (const b of buildings) {
    flatLngLats.push(b.corners[0], b.corners[1], b.corners[2], b.corners[3])
  }
  const worldPts: [number, number][] = customCoords.lngLatsToCoords(flatLngLats)
  if (!worldPts || worldPts.length !== flatLngLats.length) return null

  const macroTreeCentersWorld: [number, number][] = allTrees.length
    ? (customCoords.lngLatsToCoords(allTrees.map(t => t.center)) || [])
    : []
  const parkTreeCentersWorld: [number, number][] = parkTrees.length
    ? (customCoords.lngLatsToCoords(parkTrees.map(t => t.center)) || [])
    : []

  // ── 预构宏观行道树（随宏观楼群在近景同步淡出）与真实 1:1 园林结构（真树 + 石拱桥 + 凉亭 + 亲水栈道） ──
  const FLOATS_PER_VERT = 9
  const macroTreeVerts: number[] = []
  const parkVerts: number[] = []
  const pushVertTo = (
    arr: number[],
    x: number, y: number, z: number,
    nx: number, ny: number, nz: number,
    hRatio: number, kind: number,
  ) => {
    arr.push(x, y, z, nx, ny, nz, hRatio, kind, -1)
  }
  const pushParkVert = (
    x: number, y: number, z: number,
    nx: number, ny: number, nz: number,
    hRatio: number, kind: number,
  ) => {
    parkVerts.push(x, y, z, nx, ny, nz, hRatio, kind, -1)
  }

  const pushParkBox = (
    pts: [number, number][],
    z0: number,
    z1: number,
    kind: number,
    hBottom = 0,
    hTop = 1,
  ) => {
    const p0 = pts[0]!; const p1 = pts[1]!; const p2 = pts[2]!; const p3 = pts[3]!
    const area2 =
      (p0[0] * p1[1] - p1[0] * p0[1]) +
      (p1[0] * p2[1] - p2[0] * p1[1]) +
      (p2[0] * p3[1] - p3[0] * p2[1]) +
      (p3[0] * p0[1] - p0[0] * p3[1])
    const sign = area2 >= 0 ? 1 : -1

    pushParkVert(p0[0], p0[1], z1, 0, 0, 1, hTop, kind)
    pushParkVert(p1[0], p1[1], z1, 0, 0, 1, hTop, kind)
    pushParkVert(p2[0], p2[1], z1, 0, 0, 1, hTop, kind)

    pushParkVert(p0[0], p0[1], z1, 0, 0, 1, hTop, kind)
    pushParkVert(p2[0], p2[1], z1, 0, 0, 1, hTop, kind)
    pushParkVert(p3[0], p3[1], z1, 0, 0, 1, hTop, kind)

    for (let e = 0; e < 4; e++) {
      const a = pts[e]!; const c = pts[(e + 1) % 4]!
      const dx = c[0] - a[0]; const dy = c[1] - a[1]
      const len = Math.hypot(dx, dy) || 1
      const nx = (dy / len) * sign; const ny = (-dx / len) * sign
      pushParkVert(a[0], a[1], z0, nx, ny, 0, hBottom, kind)
      pushParkVert(c[0], c[1], z0, nx, ny, 0, hBottom, kind)
      pushParkVert(c[0], c[1], z1, nx, ny, 0, hTop, kind)

      pushParkVert(a[0], a[1], z0, nx, ny, 0, hBottom, kind)
      pushParkVert(c[0], c[1], z1, nx, ny, 0, hTop, kind)
      pushParkVert(a[0], a[1], z1, nx, ny, 0, hTop, kind)
    }
  }

  const rotatedQuad = (cx: number, cy: number, halfL: number, halfW: number, ca: number, sa: number): [number, number][] => {
    const corners: [number, number][] = [
      [-halfL, -halfW], [halfL, -halfW], [halfL, halfW], [-halfL, halfW],
    ]
    return corners.map(([lx, ly]) => [cx + lx * ca - ly * sa, cy + lx * sa + ly * ca])
  }

  // 1) 真实比例 3D 树木（6棱圆柱棕褐树干 kind=10 + 8棱圆润饱满球冠 kind=7/8/9/14，绝无怪异大棱锥）
  const TRUNK_SIDES = 6
  const CROWN_SIDES = 8
  const TRUNK_C = Array.from({ length: TRUNK_SIDES }, (_, i) => Math.cos((i / TRUNK_SIDES) * Math.PI * 2))
  const TRUNK_S = Array.from({ length: TRUNK_SIDES }, (_, i) => Math.sin((i / TRUNK_SIDES) * Math.PI * 2))
  const CROWN_C = Array.from({ length: CROWN_SIDES }, (_, i) => Math.cos((i / CROWN_SIDES) * Math.PI * 2))
  const CROWN_S = Array.from({ length: CROWN_SIDES }, (_, i) => Math.sin((i / CROWN_SIDES) * Math.PI * 2))

  const emitTreesTo = (
    targetArr: number[],
    treeList: TreeClusterPoint[],
    centersWorld: [number, number][],
    isPark: boolean,
  ) => {
    for (let ti = 0; ti < treeList.length; ti++) {
      const t = treeList[ti]!
      const center = centersWorld[ti]
      if (!center) continue
      const [cx, cy] = center
      const crownR = Math.max(3.1, Math.min(8.4, t.radius * 0.72))
      const totalH = Math.max(6.0, Math.min(13.8, t.height * 0.96))
      const trunkH = totalH * 0.36
      const crownH = totalH - trunkH
      const trunkR0 = Math.max(0.75, crownR * 0.17)
      const trunkR1 = trunkR0 * 0.72

      // 棕褐圆柱树干
      for (let s = 0; s < TRUNK_SIDES; s++) {
        const s2 = (s + 1) % TRUNK_SIDES
        const c0 = TRUNK_C[s]!; const s0 = TRUNK_S[s]!
        const c1 = TRUNK_C[s2]!; const s1 = TRUNK_S[s2]!
        const nx = (c0 + c1) * 0.5; const ny = (s0 + s1) * 0.5
        pushVertTo(targetArr, cx + c0 * trunkR0, cy + s0 * trunkR0, 0, nx, ny, 0, 0, 10)
        pushVertTo(targetArr, cx + c1 * trunkR0, cy + s1 * trunkR0, 0, nx, ny, 0, 0, 10)
        pushVertTo(targetArr, cx + c1 * trunkR1, cy + s1 * trunkR1, trunkH + 0.9, nx, ny, 0, 1, 10)

        pushVertTo(targetArr, cx + c0 * trunkR0, cy + s0 * trunkR0, 0, nx, ny, 0, 0, 10)
        pushVertTo(targetArr, cx + c1 * trunkR1, cy + s1 * trunkR1, trunkH + 0.9, nx, ny, 0, 1, 10)
        pushVertTo(targetArr, cx + c0 * trunkR1, cy + s0 * trunkR1, trunkH + 0.9, nx, ny, 0, 1, 10)
      }

      // 8棱圆润饱满三段穹顶树冠（下收腰 -> 饱满中冠 -> 柔圆顶肩 -> 冠顶）
      const hash = ((ti + (isPark ? 719 : 0)) * 2654435761) >>> 0
      const mod = hash % 100
      const tKind = isPark && mod < 11 ? 14 : mod < 24 ? 9 : (hash % 2 === 0 ? 7 : 8)
      const z0 = trunkH
      const z1 = trunkH + crownH * 0.34
      const z2 = trunkH + crownH * 0.74
      const z3 = totalH
      const r0 = crownR * 0.52
      const r1 = crownR * 1.0
      const r2 = crownR * 0.68

      for (let s = 0; s < CROWN_SIDES; s++) {
        const s2 = (s + 1) % CROWN_SIDES
        const c0 = CROWN_C[s]!; const s0 = CROWN_S[s]!
        const c1 = CROWN_C[s2]!; const s1 = CROWN_S[s2]!
        const mx = (c0 + c1) * 0.55; const my = (s0 + s1) * 0.55

        pushVertTo(targetArr, cx + c0 * r0, cy + s0 * r0, z0, mx, my, -0.35, 0.10, tKind)
        pushVertTo(targetArr, cx + c1 * r0, cy + s1 * r0, z0, mx, my, -0.35, 0.10, tKind)
        pushVertTo(targetArr, cx + c1 * r1, cy + s1 * r1, z1, mx, my, 0.12, 0.48, tKind)
        pushVertTo(targetArr, cx + c0 * r0, cy + s0 * r0, z0, mx, my, -0.35, 0.10, tKind)
        pushVertTo(targetArr, cx + c1 * r1, cy + s1 * r1, z1, mx, my, 0.12, 0.48, tKind)
        pushVertTo(targetArr, cx + c0 * r1, cy + s0 * r1, z1, mx, my, 0.12, 0.48, tKind)

        pushVertTo(targetArr, cx + c0 * r1, cy + s0 * r1, z1, mx, my, 0.38, 0.48, tKind)
        pushVertTo(targetArr, cx + c1 * r1, cy + s1 * r1, z1, mx, my, 0.38, 0.48, tKind)
        pushVertTo(targetArr, cx + c1 * r2, cy + s1 * r2, z2, mx * 0.8, my * 0.8, 0.68, 0.84, tKind)
        pushVertTo(targetArr, cx + c0 * r1, cy + s0 * r1, z1, mx, my, 0.38, 0.48, tKind)
        pushVertTo(targetArr, cx + c1 * r2, cy + s1 * r2, z2, mx * 0.8, my * 0.8, 0.68, 0.84, tKind)
        pushVertTo(targetArr, cx + c0 * r2, cy + s0 * r2, z2, mx * 0.8, my * 0.8, 0.68, 0.84, tKind)

        pushVertTo(targetArr, cx + c0 * r2, cy + s0 * r2, z2, mx * 0.55, my * 0.55, 0.84, 0.84, tKind)
        pushVertTo(targetArr, cx + c1 * r2, cy + s1 * r2, z2, mx * 0.55, my * 0.55, 0.84, 0.84, tKind)
        pushVertTo(targetArr, cx, cy, z3, 0, 0, 1, 1.0, tKind)
      }
    }
  }
  emitTreesTo(macroTreeVerts, allTrees, macroTreeCentersWorld, false)
  emitTreesTo(parkVerts, parkTrees, parkTreeCentersWorld, true)

  // 2) 公园青石步道、青石湖岸驳岸与城区公园边界石坎（kind = 11）
  const emitStoneRibbon = (pts: [number, number][], widthM: number, zTop: number, closed: boolean, kind = 11) => {
    if (pts.length < 2) return
    const n = pts.length
    const halfW = widthM * 0.5
    const segCount = closed ? n : n - 1
    for (let i = 0; i < segCount; i++) {
      const a = pts[i]!
      const b = pts[(i + 1) % n]!
      const dx = b[0] - a[0]; const dy = b[1] - a[1]
      const l = Math.hypot(dx, dy) || 1
      const nx = (-dy / l) * halfW; const ny = (dx / l) * halfW
      pushParkBox(
        [[a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny], [b[0] + nx, b[1] + ny], [a[0] + nx, a[1] + ny]],
        0,
        zTop,
        kind,
      )
    }
  }

  for (const p of parkPaths) {
    const pw: [number, number][] = customCoords.lngLatsToCoords(p.points) || []
    emitStoneRibbon(pw, p.widthM, 1.48, Boolean(p.closed), 11)
  }

  // 3) 真实 3D 石拱小桥（10 段抛物线拱面 kind=12 + 两侧汉白玉/原木护栏与望柱 kind=13 + 桥台桥墩，桥洞腾空供水流穿过）
  const emitArchedBridge = (br: ParkBridgeSpec) => {
    const c: [number, number] | undefined = customCoords.lngLatsToCoords([br.center])?.[0]
    if (!c) return
    const [cx, cy] = c
    const ca = Math.cos(br.angleRad); const sa = Math.sin(br.angleRad)
    const tx = ca; const ty = sa
    const px = -sa; const py = ca
    const halfW = br.widthM * 0.5
    const deckThick = 0.85
    const railW = 0.55
    const railH = 1.25
    const SEGS = 10
    const zAt = (u: number) => 1.65 + br.archHeightM * Math.max(0, 1 - 4 * u * u)

    for (let s = 0; s < SEGS; s++) {
      const u0 = -0.5 + s / SEGS
      const u1 = -0.5 + (s + 1) / SEGS
      const d0 = u0 * br.spanM; const d1 = u1 * br.spanM
      const z0 = zAt(u0); const z1 = zAt(u1)
      const zb0 = Math.max(0.2, z0 - deckThick); const zb1 = Math.max(0.2, z1 - deckThick)

      const x0L = cx + tx * d0 - px * halfW; const y0L = cy + ty * d0 - py * halfW
      const x0R = cx + tx * d0 + px * halfW; const y0R = cy + ty * d0 + py * halfW
      const x1L = cx + tx * d1 - px * halfW; const y1L = cy + ty * d1 - py * halfW
      const x1R = cx + tx * d1 + px * halfW; const y1R = cy + ty * d1 + py * halfW

      // 拱桥顶面（坡度微法线）
      const slopeZ = (z1 - z0) / (br.spanM / SEGS)
      const nLen = Math.hypot(slopeZ, 1) || 1
      const dnx = (-tx * slopeZ) / nLen; const dny = (-ty * slopeZ) / nLen; const dnz = 1 / nLen
      pushParkVert(x0L, y0L, z0, dnx, dny, dnz, 0.8, 12)
      pushParkVert(x1L, y1L, z1, dnx, dny, dnz, 0.8, 12)
      pushParkVert(x1R, y1R, z1, dnx, dny, dnz, 0.8, 12)
      pushParkVert(x0L, y0L, z0, dnx, dny, dnz, 0.8, 12)
      pushParkVert(x1R, y1R, z1, dnx, dny, dnz, 0.8, 12)
      pushParkVert(x0R, y0R, z0, dnx, dny, dnz, 0.8, 12)

      // 桥拱左右侧面石板
      pushParkVert(x0L, y0L, zb0, -px, -py, 0, 0.5, 12)
      pushParkVert(x1L, y1L, zb1, -px, -py, 0, 0.5, 12)
      pushParkVert(x1L, y1L, z1, -px, -py, 0, 0.8, 12)
      pushParkVert(x0L, y0L, zb0, -px, -py, 0, 0.5, 12)
      pushParkVert(x1L, y1L, z1, -px, -py, 0, 0.8, 12)
      pushParkVert(x0L, y0L, z0, -px, -py, 0, 0.8, 12)

      pushParkVert(x0R, y0R, zb0, px, py, 0, 0.5, 12)
      pushParkVert(x1R, y1R, zb1, px, py, 0, 0.5, 12)
      pushParkVert(x1R, y1R, z1, px, py, 0, 0.8, 12)
      pushParkVert(x0R, y0R, zb0, px, py, 0, 0.5, 12)
      pushParkVert(x1R, y1R, z1, px, py, 0, 0.8, 12)
      pushParkVert(x0R, y0R, z0, px, py, 0, 0.8, 12)

      // 左右两侧拱桥护栏
      for (const side of [-1, 1]) {
        const ro = halfW * side
        const ri = (halfW - railW) * side
        const a0x = cx + tx * d0 + px * ro; const a0y = cy + ty * d0 + py * ro
        const a1x = cx + tx * d1 + px * ro; const a1y = cy + ty * d1 + py * ro
        const b0x = cx + tx * d0 + px * ri; const b0y = cy + ty * d0 + py * ri
        const b1x = cx + tx * d1 + px * ri; const b1y = cy + ty * d1 + py * ri

        pushParkVert(a0x, a0y, z0 + railH, 0, 0, 1, 1, 13)
        pushParkVert(a1x, a1y, z1 + railH, 0, 0, 1, 1, 13)
        pushParkVert(b1x, b1y, z1 + railH, 0, 0, 1, 1, 13)
        pushParkVert(a0x, a0y, z0 + railH, 0, 0, 1, 1, 13)
        pushParkVert(b1x, b1y, z1 + railH, 0, 0, 1, 1, 13)
        pushParkVert(b0x, b0y, z0 + railH, 0, 0, 1, 1, 13)

        pushParkVert(a0x, a0y, z0, px * side, py * side, 0, 0.5, 13)
        pushParkVert(a1x, a1y, z1, px * side, py * side, 0, 0.5, 13)
        pushParkVert(a1x, a1y, z1 + railH, px * side, py * side, 0, 1, 13)
        pushParkVert(a0x, a0y, z0, px * side, py * side, 0, 0.5, 13)
        pushParkVert(a1x, a1y, z1 + railH, px * side, py * side, 0, 1, 13)
        pushParkVert(a0x, a0y, z0 + railH, px * side, py * side, 0, 1, 13)
      }
    }

    // 两侧青石桥台与入水双墩（中孔敞开让活水流过）
    for (const uPier of [-0.45, -0.24, 0.24, 0.45]) {
      const d = uPier * br.spanM
      const zp = zAt(uPier) - 0.35
      pushParkBox(rotatedQuad(cx + tx * d, cy + ty * d, 1.35, halfW * 1.06, ca, sa), 0, zp, 12)
    }
  }
  for (const br of parkBridges) emitArchedBridge(br)

  // 4) 真实 3D 公园中式观景凉亭（双层青石台基 kind=11 + 四根朱红亭柱 kind=15 + 重檐攒尖黛瓦亭顶 kind=16）
  const emitChinesePavilion = (pav: ParkPavilionSpec) => {
    const c: [number, number] | undefined = customCoords.lngLatsToCoords([pav.center])?.[0]
    if (!c) return
    const [cx, cy] = c
    const ang = pav.angleRad || 0
    const ca = Math.cos(ang); const sa = Math.sin(ang)
    const half = pav.sizeM * 0.5
    const plinthZ = 1.4
    const eaveZ = pav.heightM * 0.56
    const midRoofZ = pav.heightM * 0.78
    const peakZ = pav.heightM

    // 两级青石基座
    pushParkBox(rotatedQuad(cx, cy, half * 1.18, half * 1.18, ca, sa), 0, 0.75, 11)
    pushParkBox(rotatedQuad(cx, cy, half, half, ca, sa), 0.75, plinthZ, 11)

    // 四角朱红亭柱
    const colOff = half * 0.72
    const colHalf = Math.max(0.45, pav.sizeM * 0.055)
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const lx = sx * colOff; const ly = sy * colOff
        const px = cx + lx * ca - ly * sa
        const py = cy + lx * sa + ly * ca
        pushParkBox(rotatedQuad(px, py, colHalf, colHalf, ca, sa), plinthZ, eaveZ, 15)
      }
    }

    // 下檐外挑攒尖坡顶 + 上檐尖顶 + 金色宝顶
    const eaveOuter = rotatedQuad(cx, cy, half * 1.34, half * 1.34, ca, sa)
    const eaveMid = rotatedQuad(cx, cy, half * 0.64, half * 0.64, ca, sa)
    const upperBase = rotatedQuad(cx, cy, half * 0.76, half * 0.76, ca, sa)
    for (let e = 0; e < 4; e++) {
      const e2 = (e + 1) % 4
      const a0 = eaveOuter[e]!; const a1 = eaveOuter[e2]!
      const b0 = eaveMid[e]!; const b1 = eaveMid[e2]!
      const dx = a1[0] - a0[0]; const dy = a1[1] - a0[1]
      const l = Math.hypot(dx, dy) || 1
      const nx = (dy / l) * 0.6; const ny = (-dx / l) * 0.6

      pushParkVert(a0[0], a0[1], eaveZ - 0.25, nx, ny, 0.78, 0.2, 16)
      pushParkVert(a1[0], a1[1], eaveZ - 0.25, nx, ny, 0.78, 0.2, 16)
      pushParkVert(b1[0], b1[1], midRoofZ, nx, ny, 0.78, 0.7, 16)
      pushParkVert(a0[0], a0[1], eaveZ - 0.25, nx, ny, 0.78, 0.2, 16)
      pushParkVert(b1[0], b1[1], midRoofZ, nx, ny, 0.78, 0.7, 16)
      pushParkVert(b0[0], b0[1], midRoofZ, nx, ny, 0.78, 0.7, 16)

      const u0 = upperBase[e]!; const u1 = upperBase[e2]!
      pushParkVert(u0[0], u0[1], midRoofZ - 0.2, nx, ny, 0.72, 0.65, 16)
      pushParkVert(u1[0], u1[1], midRoofZ - 0.2, nx, ny, 0.72, 0.65, 16)
      pushParkVert(cx, cy, peakZ, 0, 0, 1, 1.0, 16)
    }
    pushParkBox(rotatedQuad(cx, cy, 0.55, 0.55, ca, sa), peakZ - 0.2, peakZ + 0.85, 16, 0.95, 1.0)
  }
  for (const pav of parkPavilions) emitChinesePavilion(pav)

  // 5) 亲水木栈道观景平台（原木台面 + 水下木桩 kind=13）
  const emitWatersideDeck = (dk: ParkDeckSpec) => {
    const c: [number, number] | undefined = customCoords.lngLatsToCoords([dk.center])?.[0]
    if (!c) return
    const [cx, cy] = c
    const ca = Math.cos(dk.angleRad); const sa = Math.sin(dk.angleRad)
    const hw = dk.widthM * 0.5; const hd = dk.depthM * 0.5
    pushParkBox(rotatedQuad(cx, cy, hw, hd, ca, sa), 1.55, 2.25, 13)
    for (const sx of [-0.78, 0.78]) {
      for (const sy of [-0.72, 0.72]) {
        const lx = sx * hw; const ly = sy * hd
        pushParkBox(rotatedQuad(cx + lx * ca - ly * sa, cy + lx * sa + ly * ca, 0.65, 0.65, ca, sa), 0, 1.6, 10)
      }
    }
  }
  for (const dk of parkDecks) emitWatersideDeck(dk)

  // 6) 高德 1:1 实景建筑多边形（5,853 栋真实轮廓 + 实测楼层高度，耳切屋顶 + 真实立面法线，近景 zoom>=14.4 与行道树共深度缓冲渲染）
  const realBldVerts: number[] = []
  const pushRealBldVert = (
    x: number, y: number, z: number,
    nx: number, ny: number, nz: number,
    hRatio: number, kind: number, tIdx: number,
  ) => {
    realBldVerts.push(x, y, z, nx, ny, nz, hRatio, kind, tIdx)
  }
  const realBuildings = getRealXiajinBuildings()
  for (let i = 0; i < realBuildings.length; i++) {
    const rb = realBuildings[i]!
    const polyW: [number, number][] = customCoords.lngLatsToCoords(rb.polygon) || []
    if (polyW.length < 3) continue
    const tris = earcut2D(polyW)
    if (!tris.length) continue
    let area2 = 0
    for (let k = 0; k < polyW.length; k++) {
      const a = polyW[k]!, b = polyW[(k + 1) % polyW.length]!
      area2 += a[0] * b[1] - b[0] * a[1]
    }
    const sign = area2 >= 0 ? 1 : -1
    const z1 = rb.heightMerc
    const kind = rb.kind
    const tIdx = rb.townIdx

    // 屋顶耳切三角面
    for (let t = 0; t < tris.length; t++) {
      const [i0, i1, i2] = tris[t]!
      const p0 = polyW[i0]!, p1 = polyW[i1]!, p2 = polyW[i2]!
      pushRealBldVert(p0[0], p0[1], z1, 0, 0, 1, 1, kind, tIdx)
      pushRealBldVert(p1[0], p1[1], z1, 0, 0, 1, 1, kind, tIdx)
      pushRealBldVert(p2[0], p2[1], z1, 0, 0, 1, 1, kind, tIdx)
    }
    // 四周真实立面墙体
    for (let e = 0; e < polyW.length; e++) {
      const a = polyW[e]!, c = polyW[(e + 1) % polyW.length]!
      const dx = c[0] - a[0], dy = c[1] - a[1]
      const len = Math.hypot(dx, dy) || 1
      const nx = (dy / len) * sign, ny = (-dx / len) * sign
      pushRealBldVert(a[0], a[1], 0, nx, ny, 0, 0, kind, tIdx)
      pushRealBldVert(c[0], c[1], 0, nx, ny, 0, 0, kind, tIdx)
      pushRealBldVert(c[0], c[1], z1, nx, ny, 0, 1, kind, tIdx)
      pushRealBldVert(a[0], a[1], 0, nx, ny, 0, 0, kind, tIdx)
      pushRealBldVert(c[0], c[1], z1, nx, ny, 0, 1, kind, tIdx)
      pushRealBldVert(a[0], a[1], z1, nx, ny, 0, 1, kind, tIdx)
    }
  }

  // ── 合并宏观城市建筑/宏观树阵 + 真实 1:1 园林结构 + 高德 1:1 实景楼宇静态 VBO（9 float / 顶点，末尾预留单栋聚焦槽位） ──
  const FOCUSED_SLOT_VERTS = 90
  const bldData = new Float32Array(
    (computeBuildingVerts(buildings, zones) + FOCUSED_SLOT_VERTS) * FLOATS_PER_VERT + macroTreeVerts.length + parkVerts.length + realBldVerts.length,
  )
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

  // 分段构建 VBO：宏观轮廓楼群与宏观行道树（0..hqEndVert，近景 14.2→15.2 同步平滑淡出） -> 真实 1:1 园林桥梁/凉亭/栈道/公园树阵（hqEndVert..totalBldVerts，全缩放常驻顶层）
  for (let i = 0; i < buildings.length; i++) {
    if (buildings[i]!.kind !== 3) emitBuilding(i)
  }
  for (let i = 0; i < buildings.length; i++) {
    if (buildings[i]!.kind === 3) emitBuilding(i)
  }
  if (macroTreeVerts.length) {
    bldData.set(macroTreeVerts, ptr)
    ptr += macroTreeVerts.length
  }
  const hqEndVert = ptr / FLOATS_PER_VERT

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

  // 追加真实 3D 园林建筑与摇曳真树顶点
  if (parkVerts.length) {
    bldData.set(parkVerts, ptr)
    ptr += parkVerts.length
  }
  const totalBldVerts = ptr / FLOATS_PER_VERT
  // 追加高德 1:1 实景建筑多边形顶点（主城区与经开区 5,853 栋带真实楼层窗格）
  const realBldStartVert = totalBldVerts
  if (realBldVerts.length) {
    bldData.set(realBldVerts, ptr)
    ptr += realBldVerts.length
  }
  const realBldEndVert = ptr / FLOATS_PER_VERT
  const focusedSlotFloatStart = ptr

  // ── 预转换夏津县界外轮廓与县纪委主楼世界坐标（供 3D 光幕围栏与 3D 流光飞线复用） ──
  const borderWorldPts: [number, number][] = customCoords.lngLatsToCoords(countyOutlineLngLat) || []
  const hqWorld: [number, number] = (customCoords.lngLatsToCoords([XIAJIN_HQ_LNGLAT])?.[0]) || [0, 0]

  // ── FX 动态几何构建器（10 float / 顶点；拆分为底层 underlay zIndex=18 与顶层 overlay zIndex=30 夹住 AMap.Buildings zIndex=24） ──
  const FX_FLOATS = 10
  let fxBeacons: RiskBeaconInput[] = []
  let fxArcs: ArcTargetInput[] = []
  let fxOpts = { wall: true, pillars: true, arcs: true, rivers: true }
  let underlayFxVertCount = 0
  let overlayFxVertCount = 0
  let underlayFxDirty = true
  let overlayFxDirty = true
  let underlayFxData = new Float32Array(0)
  let overlayFxData = new Float32Array(0)
  let staticUnderlayFxArr = new Float32Array(0)
  let staticOverlayFxArr = new Float32Array(0)
  let staticFxKey = ''
  let dynamicFxKey = ''

  const computeDynamicFxKey = (dark: boolean) => {
    const pOn = fxOpts.pillars ? 1 : 0
    const aOn = fxOpts.arcs ? 1 : 0
    let k = `${dark ? 1 : 0}|${pOn}|${aOn}|`
    if (pOn) {
      for (let i = 0; i < fxBeacons.length; i++) {
        const b = fxBeacons[i]!
        if (!b.focused && b.level !== 'high') continue
        k += `${b.id}:${b.level}:${b.focused ? 1 : 0}:${b.lngLat[0].toFixed(4)},${b.lngLat[1].toFixed(4)};`
      }
    }
    k += '#'
    if (aOn) {
      for (let i = 0; i < fxArcs.length; i++) {
        const a = fxArcs[i]!
        k += `${a.level}:${a.lngLat[0].toFixed(4)},${a.lngLat[1].toFixed(4)};`
      }
    }
    return k
  }

  const ensureStaticFx = (dark: boolean) => {
    const nextKey = `${dark ? 1 : 0}|${fxOpts.wall ? 1 : 0}|${fxOpts.rivers ? 1 : 0}`
    if (nextKey === staticFxKey) return false
    staticFxKey = nextKey
    const underlayVerts: number[] = []
    const overlayVerts: number[] = []
    const pushFxTo = (
      target: number[],
      x: number, y: number, z: number,
      r: number, g: number, b: number, a: number,
      t: number, fxType: number, phase: number,
    ) => {
      target.push(x, y, z, r, g, b, a, t, fxType, phase)
    }

    // 1. 夏津县界：立体浮雕边墙（fxType = 0，顶层 overlay） + 最外围贴地柔和光圈（fxType = 4）与红线环绕流光带（fxType = 6，底层 underlay）
    if (fxOpts.wall && borderWorldPts.length > 2) {
      const wallH = 68
      const [wr, wg, wb, wa] = dark
        ? [0.86, 0.28, 0.30, 0.42]
        : [0.80, 0.24, 0.22, 0.34]
      const [hr, hg, hb, ha] = dark
        ? [0.86, 0.32, 0.32, 0.54]
        : [0.88, 0.56, 0.26, 0.50]
      const [fr, fg, fb, fa] = dark
        ? [0.94, 0.32, 0.32, 0.92]
        : [0.84, 0.18, 0.20, 0.90]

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

        // 立体浮雕边墙（归入顶层 overlay，不被近景建筑遮挡）
        pushFxTo(overlayVerts, a[0], a[1], 0, wr, wg, wb, wa, 0, 0, ph0)
        pushFxTo(overlayVerts, b[0], b[1], 0, wr, wg, wb, wa, 0, 0, ph1)
        pushFxTo(overlayVerts, b[0], b[1], wallH, wr, wg, wb, wa, 1, 0, ph1)

        pushFxTo(overlayVerts, a[0], a[1], 0, wr, wg, wb, wa, 0, 0, ph0)
        pushFxTo(overlayVerts, b[0], b[1], wallH, wr, wg, wb, wa, 1, 0, ph1)
        pushFxTo(overlayVerts, a[0], a[1], wallH, wr, wg, wb, wa, 1, 0, ph0)

        // 最外围向外羽化的贴地光圈带（底层 underlay）
        pushFxTo(underlayVerts, a[0], a[1], 3, hr, hg, hb, ha, 0, 4, ph0)
        pushFxTo(underlayVerts, b[0], b[1], 3, hr, hg, hb, ha, 0, 4, ph1)
        pushFxTo(underlayVerts, bo[0], bo[1], 3, hr, hg, hb, ha, 1, 4, ph1)

        pushFxTo(underlayVerts, a[0], a[1], 3, hr, hg, hb, ha, 0, 4, ph0)
        pushFxTo(underlayVerts, bo[0], bo[1], 3, hr, hg, hb, ha, 1, 4, ph1)
        pushFxTo(underlayVerts, ao[0], ao[1], 3, hr, hg, hb, ha, 1, 4, ph0)

        // 最外围红线专属环县朱砂流光丝带（底层 underlay）
        pushFxTo(underlayVerts, ri0[0], ri0[1], 4.5, fr, fg, fb, fa, 0, 6, ph0)
        pushFxTo(underlayVerts, ro0[0], ro0[1], 4.5, fr, fg, fb, fa, 1, 6, ph0)
        pushFxTo(underlayVerts, ro1[0], ro1[1], 4.5, fr, fg, fb, fa, 1, 6, ph1)

        pushFxTo(underlayVerts, ri0[0], ri0[1], 4.5, fr, fg, fb, fa, 0, 6, ph0)
        pushFxTo(underlayVerts, ro1[0], ro1[1], 4.5, fr, fg, fb, fa, 1, 6, ph1)
        pushFxTo(underlayVerts, ri1[0], ri1[1], 4.5, fr, fg, fb, fa, 0, 6, ph1)
      }
    }

    // 1b. 县纪委监委监督中心（花园街49号）贴地双环逆向罗盘准星与双波涟漪（底层 underlay）
    if (hqWorld[0] !== 0 || hqWorld[1] !== 0) {
      const span = 260
      const [hx, hy] = hqWorld
      const [hr, hg, hb, ha] = dark ? [0.95, 0.42, 0.38, 0.90] : [0.82, 0.18, 0.22, 0.84]
      pushFxTo(underlayVerts, hx - span, hy - span, 4.2, hr, hg, hb, ha, 0, 7, 0)
      pushFxTo(underlayVerts, hx + span, hy - span, 4.2, hr, hg, hb, ha, 1, 7, 0)
      pushFxTo(underlayVerts, hx + span, hy + span, 4.2, hr, hg, hb, ha, 1, 7, 1)

      pushFxTo(underlayVerts, hx - span, hy - span, 4.2, hr, hg, hb, ha, 0, 7, 0)
      pushFxTo(underlayVerts, hx + span, hy + span, 4.2, hr, hg, hb, ha, 1, 7, 1)
      pushFxTo(underlayVerts, hx - span, hy + span, 4.2, hr, hg, hb, ha, 0, 7, 1)
    }

    // 2. 地表水系与生态公园（严格分层顺序：A 乡野干流堤岸草带 → B 公园林地 → C 湖泊水库 → D 流动河道，零草压湖）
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

      // 城区直线渠使用精准微倒角折线（杜绝样条过冲压占沿河楼宇），乡野蜿蜒大河使用柔和样条平滑
      const bevelPolyline = (pts: [number, number][], bevelM = 5): [number, number][] => {
        if (pts.length <= 2) return pts
        const out: [number, number][] = [pts[0]!]
        for (let i = 1; i < pts.length - 1; i++) {
          const prev = pts[i - 1]!, cur = pts[i]!, next = pts[i + 1]!
          const d1x = cur[0] - prev[0], d1y = cur[1] - prev[1], l1 = Math.hypot(d1x, d1y)
          const d2x = next[0] - cur[0], d2y = next[1] - cur[1], l2 = Math.hypot(d2x, d2y)
          if (l1 < 1 || l2 < 1) continue
          const b = Math.min(bevelM, l1 * 0.28, l2 * 0.28)
          out.push([cur[0] - (d1x / l1) * b, cur[1] - (d1y / l1) * b])
          out.push([cur[0] + (d2x / l2) * b, cur[1] + (d2y / l2) * b])
        }
        out.push(pts[pts.length - 1]!)
        return out
      }

      // 预构所有河道几何（仅乡野三大干流 !ww.urban 启用河岸草带，城区河渠贴合高德实景直渠不外溢）
      const allWaterways = [
        ...waterwaysLngLat.map(w => ({ ...w, withBank: !w.urban, zElev: 1.36 })),
        ...parkStreams.map(s => ({ ...s, urban: true, withBank: false, zElev: 1.38 })),
      ]
      const preparedRivers: {
        withBank: boolean
        zElev: number
        halfW: number
        speed: number
        pts: [number, number][]
        lens: number[]
        leftPts: [number, number][]
        rightPts: [number, number][]
        bankLeftPts: [number, number][]
        bankRightPts: [number, number][]
      }[] = []

      for (const ww of allWaterways) {
        const rawW: [number, number][] = customCoords.lngLatsToCoords(ww.points) || []
        const pts = ww.urban ? bevelPolyline(rawW, 5) : catmullSubdivide(rawW, 8)
        if (pts.length < 2) continue
        const halfW = ww.widthM * 0.44
        const bankHalfW = halfW * 1.55
        let accLen = 0
        const lens: number[] = [0]
        for (let i = 1; i < pts.length; i++) {
          accLen += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1])
          lens.push(accLen)
        }
        const leftPts: [number, number][] = []
        const rightPts: [number, number][] = []
        const bankLeftPts: [number, number][] = []
        const bankRightPts: [number, number][] = []
        for (let i = 0; i < pts.length; i++) {
          const prev = pts[Math.max(0, i - 1)]!
          const next = pts[Math.min(pts.length - 1, i + 1)]!
          const dx = next[0] - prev[0], dy = next[1] - prev[1]
          const l = Math.hypot(dx, dy) || 1
          const nx = -dy / l, ny = dx / l
          leftPts.push([pts[i]![0] + nx * halfW, pts[i]![1] + ny * halfW])
          rightPts.push([pts[i]![0] - nx * halfW, pts[i]![1] - ny * halfW])
          if (ww.withBank) {
            bankLeftPts.push([pts[i]![0] + nx * bankHalfW, pts[i]![1] + ny * bankHalfW])
            bankRightPts.push([pts[i]![0] - nx * bankHalfW, pts[i]![1] - ny * bankHalfW])
          }
        }
        preparedRivers.push({
          withBank: ww.withBank,
          zElev: ww.zElev,
          halfW,
          speed: ww.speed,
          pts,
          lens,
          leftPts,
          rightPts,
          bankLeftPts,
          bankRightPts,
        })
      }

      // Pass A：仅乡野干流（卫运河/马颊河/沙河）柔和堤岸草带，最先绘制于最底层
      const [gr, gg, gb, ga] = dark ? [0.09, 0.30, 0.21, 0.34] : [0.40, 0.68, 0.36, 0.30]
      for (const rv of preparedRivers) {
        if (!rv.withBank) continue
        for (let i = 0; i < rv.pts.length - 1; i++) {
          const c0 = rv.pts[i]!, c1 = rv.pts[i + 1]!
          const bl0 = rv.bankLeftPts[i]!, bl1 = rv.bankLeftPts[i + 1]!
          const br0 = rv.bankRightPts[i]!, br1 = rv.bankRightPts[i + 1]!
          pushFxTo(underlayVerts, c0[0], c0[1], 0.96, gr, gg, gb, ga, 0.0, 8, 0.8)
          pushFxTo(underlayVerts, bl0[0], bl0[1], 0.96, gr, gg, gb, ga, 1.0, 8, 0.8)
          pushFxTo(underlayVerts, bl1[0], bl1[1], 0.96, gr, gg, gb, ga, 1.0, 8, 0.8)

          pushFxTo(underlayVerts, c0[0], c0[1], 0.96, gr, gg, gb, ga, 0.0, 8, 0.8)
          pushFxTo(underlayVerts, bl1[0], bl1[1], 0.96, gr, gg, gb, ga, 1.0, 8, 0.8)
          pushFxTo(underlayVerts, c1[0], c1[1], 0.96, gr, gg, gb, ga, 0.0, 8, 0.8)

          pushFxTo(underlayVerts, c0[0], c0[1], 0.96, gr, gg, gb, ga, 0.0, 8, 0.8)
          pushFxTo(underlayVerts, br0[0], br0[1], 0.96, gr, gg, gb, ga, 1.0, 8, 0.8)
          pushFxTo(underlayVerts, br1[0], br1[1], 0.96, gr, gg, gb, ga, 1.0, 8, 0.8)

          pushFxTo(underlayVerts, c0[0], c0[1], 0.96, gr, gg, gb, ga, 0.0, 8, 0.8)
          pushFxTo(underlayVerts, br1[0], br1[1], 0.96, gr, gg, gb, ga, 1.0, 8, 0.8)
          pushFxTo(underlayVerts, c1[0], c1[1], 0.96, gr, gg, gb, ga, 0.0, 8, 0.8)
        }
      }

      // 通用耳切+中点+重心细分多边形发射器（零凹形折边自交，所有细长湖泊与 L 型林区岸线均匀羽化）
      const emitEarcutZone = (lz: (typeof xiajinDynamicLandscapes)[number]) => {
        const polyW: [number, number][] = customCoords.lngLatsToCoords(lz.polygon) || []
        if (polyW.length < 3) return
        const earTris = earcut2D(polyW)
        if (!earTris.length) return

        const isLake = lz.kind === 'lake'
        const zElev = isLake ? 1.32 : 1.02
        const fxType = isLake ? 9 : 8
        const ph = lz.kind === 'meadow' ? 1.0 : 0.0
        const [r, g, b, a] = isLake
          ? (dark ? [0.16, 0.64, 0.80, 0.84] : [0.24, 0.66, 0.80, 0.82])
          : lz.kind === 'meadow'
            ? (dark ? [0.10, 0.32, 0.22, 0.44] : [0.42, 0.68, 0.36, 0.36])
            : (dark ? [0.10, 0.32, 0.22, 0.48] : [0.38, 0.66, 0.35, 0.40])

        // 1→4 中点细分子三角形，并测算最大内陆距用于归一化岸边羽化宽度
        const subTris: [[number, number], [number, number], [number, number]][] = []
        let maxInteriorDist = 0
        for (const [i0, i1, i2] of earTris) {
          const p0 = polyW[i0]!, p1 = polyW[i1]!, p2 = polyW[i2]!
          const m01: [number, number] = [(p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5]
          const m12: [number, number] = [(p1[0] + p2[0]) * 0.5, (p1[1] + p2[1]) * 0.5]
          const m20: [number, number] = [(p2[0] + p0[0]) * 0.5, (p2[1] + p0[1]) * 0.5]
          const quad: [[number, number], [number, number], [number, number]][] = [
            [p0, m01, m20],
            [m01, p1, m12],
            [m20, m12, p2],
            [m01, m12, m20],
          ]
          for (const st of quad) {
            subTris.push(st)
            const cen: [number, number] = [
              (st[0][0] + st[1][0] + st[2][0]) / 3,
              (st[0][1] + st[1][1] + st[2][1]) / 3,
            ]
            const d = pointToPolyEdgeDist(cen, polyW)
            if (d > maxInteriorDist) maxInteriorDist = d
          }
        }
        const featherM = isLake
          ? Math.max(4, Math.min(14, maxInteriorDist * 0.45))
          : Math.max(6, Math.min(28, maxInteriorDist * 0.72))
        const radialAt = (pt: [number, number]) => {
          const d = pointToPolyEdgeDist(pt, polyW)
          return Math.max(0, Math.min(1, 1 - d / featherM))
        }

        for (const [a0, a1, a2] of subTris) {
          const cen: [number, number] = [(a0[0] + a1[0] + a2[0]) / 3, (a0[1] + a1[1] + a2[1]) / 3]
          const ra0 = radialAt(a0), ra1 = radialAt(a1), ra2 = radialAt(a2), rc = radialAt(cen)
          pushFxTo(underlayVerts, a0[0], a0[1], zElev, r, g, b, a, ra0, fxType, ph)
          pushFxTo(underlayVerts, a1[0], a1[1], zElev, r, g, b, a, ra1, fxType, ph)
          pushFxTo(underlayVerts, cen[0], cen[1], zElev, r, g, b, a, rc, fxType, ph)

          pushFxTo(underlayVerts, a1[0], a1[1], zElev, r, g, b, a, ra1, fxType, ph)
          pushFxTo(underlayVerts, a2[0], a2[1], zElev, r, g, b, a, ra2, fxType, ph)
          pushFxTo(underlayVerts, cen[0], cen[1], zElev, r, g, b, a, rc, fxType, ph)

          pushFxTo(underlayVerts, a2[0], a2[1], zElev, r, g, b, a, ra2, fxType, ph)
          pushFxTo(underlayVerts, a0[0], a0[1], zElev, r, g, b, a, ra0, fxType, ph)
          pushFxTo(underlayVerts, cen[0], cen[1], zElev, r, g, b, a, rc, fxType, ph)
        }
      }

      // Pass B：先绘全部公园与黄河故道林地
      for (const lz of xiajinDynamicLandscapes) {
        if (lz.kind !== 'lake') emitEarcutZone(lz)
      }
      // Pass C：再绘全部真实湖泊与水库（压在草地与林地之上，永不被绿带遮挡）
      for (const lz of xiajinDynamicLandscapes) {
        if (lz.kind === 'lake') emitEarcutZone(lz)
      }

      // Pass D：最后绘全部河道与水渠活水表面
      const ra = dark ? 0.86 : 0.88
      for (const rv of preparedRivers) {
        for (let i = 0; i < rv.pts.length - 1; i++) {
          const m0 = rv.lens[i]!
          const m1 = rv.lens[i + 1]!
          const l0 = rv.leftPts[i]!, r0 = rv.rightPts[i]!, l1 = rv.leftPts[i + 1]!, r1 = rv.rightPts[i + 1]!
          pushFxTo(underlayVerts, l0[0], l0[1], rv.zElev, rv.halfW, rv.speed, 0, ra, m0, 5, 0)
          pushFxTo(underlayVerts, r0[0], r0[1], rv.zElev, rv.halfW, rv.speed, 0, ra, m0, 5, 1)
          pushFxTo(underlayVerts, r1[0], r1[1], rv.zElev, rv.halfW, rv.speed, 0, ra, m1, 5, 1)

          pushFxTo(underlayVerts, l0[0], l0[1], rv.zElev, rv.halfW, rv.speed, 0, ra, m0, 5, 0)
          pushFxTo(underlayVerts, r1[0], r1[1], rv.zElev, rv.halfW, rv.speed, 0, ra, m1, 5, 1)
          pushFxTo(underlayVerts, l1[0], l1[1], rv.zElev, rv.halfW, rv.speed, 0, ra, m1, 5, 0)
        }
      }
    }

    staticUnderlayFxArr = new Float32Array(underlayVerts)
    staticOverlayFxArr = new Float32Array(overlayVerts)
    return true
  }

  const rebuildFxGeometry = (dark: boolean, force = false) => {
    const staticChanged = ensureStaticFx(dark)
    const nextDynKey = computeDynamicFxKey(dark)
    if (!force && !staticChanged && nextDynKey === dynamicFxKey) return false
    dynamicFxKey = nextDynKey

    const dynUnderlayVerts: number[] = []
    const dynOverlayVerts: number[] = []
    const pushFxTo = (
      target: number[],
      x: number, y: number, z: number,
      r: number, g: number, b: number, a: number,
      t: number, fxType: number, phase: number,
    ) => {
      target.push(x, y, z, r, g, b, a, t, fxType, phase)
    }

    // 2. 地面细纹脉冲扩散波纹环（fxType = 2，底层 underlay）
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
          pushFxTo(dynUnderlayVerts, cx, cy, 3, r, g, b, a, 0, 2, ph)
          pushFxTo(dynUnderlayVerts, cx + Math.cos(a0) * ringR, cy + Math.sin(a0) * ringR, 3, r, g, b, a, 1, 2, ph)
          pushFxTo(dynUnderlayVerts, cx + Math.cos(a1) * ringR, cy + Math.sin(a1) * ringR, 3, r, g, b, a, 1, 2, ph)
        }
      }
    }

    // 3. 纤细赤金督办弧线（fxType = 3，顶层 overlay，高空飞越 AMap.Buildings 而不被遮挡）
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

          pushFxTo(dynOverlayVerts, x0 - px * ribbonW, y0 - py * ribbonW, z0, r, g, b, a, t0, 3, ph)
          pushFxTo(dynOverlayVerts, x0 + px * ribbonW, y0 + py * ribbonW, z0, r, g, b, a, t0, 3, ph)
          pushFxTo(dynOverlayVerts, x1 + px * ribbonW, y1 + py * ribbonW, z1, r, g, b, a, t1, 3, ph)

          pushFxTo(dynOverlayVerts, x0 - px * ribbonW, y0 - py * ribbonW, z0, r, g, b, a, t0, 3, ph)
          pushFxTo(dynOverlayVerts, x1 + px * ribbonW, y1 + py * ribbonW, z1, r, g, b, a, t1, 3, ph)
          pushFxTo(dynOverlayVerts, x1 - px * ribbonW, y1 - py * ribbonW, z1, r, g, b, a, t1, 3, ph)

          const vh = ribbonW * 0.72
          pushFxTo(dynOverlayVerts, x0, y0, Math.max(2, z0 - vh), r, g, b, a * 0.85, t0, 3, ph)
          pushFxTo(dynOverlayVerts, x0, y0, z0 + vh, r, g, b, a * 0.85, t0, 3, ph)
          pushFxTo(dynOverlayVerts, x1, y1, z1 + vh, r, g, b, a * 0.85, t1, 3, ph)

          pushFxTo(dynOverlayVerts, x0, y0, Math.max(2, z0 - vh), r, g, b, a * 0.85, t0, 3, ph)
          pushFxTo(dynOverlayVerts, x1, y1, z1 + vh, r, g, b, a * 0.85, t1, 3, ph)
          pushFxTo(dynOverlayVerts, x1, y1, Math.max(2, z1 - vh), r, g, b, a * 0.85, t1, 3, ph)
        }
      }
    }

    const mergedUnder = new Float32Array(staticUnderlayFxArr.length + dynUnderlayVerts.length)
    mergedUnder.set(staticUnderlayFxArr, 0)
    if (dynUnderlayVerts.length) mergedUnder.set(dynUnderlayVerts, staticUnderlayFxArr.length)
    underlayFxData = mergedUnder
    underlayFxVertCount = mergedUnder.length / FX_FLOATS
    underlayFxDirty = true

    const mergedOver = new Float32Array(staticOverlayFxArr.length + dynOverlayVerts.length)
    mergedOver.set(staticOverlayFxArr, 0)
    if (dynOverlayVerts.length) mergedOver.set(dynOverlayVerts, staticOverlayFxArr.length)
    overlayFxData = mergedOver
    overlayFxVertCount = mergedOver.length / FX_FLOATS
    overlayFxDirty = true
    return true
  }

  let isDark = initialDark
  let fogAmount = initialFog
  let visible = true
  let macroBuildingsVisible = true
  const townStates = new Float32Array(15)
  let hasSelection = 0

  let glRef: any = null
  let bldProg: WebGLProgram | null = null
  let fxProg: WebGLProgram | null = null
  let bldVbo: WebGLBuffer | null = null
  let underlayFxVbo: WebGLBuffer | null = null
  let overlayFxVbo: WebGLBuffer | null = null
  let bldVao: any = null
  let underlayFxVao: any = null
  let overlayFxVao: any = null
  let vaoExt: any = null

  let uMVP: WebGLUniformLocation | null = null
  let uHeightScale: WebGLUniformLocation | null = null
  let uParkHeightScale: WebGLUniformLocation | null = null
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
  let uBldZoomLoc: WebGLUniformLocation | null = null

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
    visible ||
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
  let pendingSample = false
  let drawInterval = 20

  const bindVao = (v: any) => {
    if (!glRef) return
    if (typeof glRef.bindVertexArray === 'function') glRef.bindVertexArray(v)
    else if (vaoExt) vaoExt.bindVertexArrayOES(v)
  }

  const refresh = () => {
    try { map.render?.() } catch { /* noop */ }
  }

  // 只对主动发起的特效重绘采样。慢帧后给指针响应和页面导航留出时间。
  const animLoop = (ts: number) => {
    if (paused || destroyed || document.hidden || interacting || !hasAnimatedFx()) { animRaf = 0; return }
    animRaf = window.requestAnimationFrame(animLoop)
    if (pendingSample) {
      pendingSample = false
      const cost = ts - lastAnimPush
      if (cost > 45 && cost < 500) drawInterval = Math.min(240, cost * 1.65)
      else drawInterval = Math.max(20, drawInterval * .72)
    }
    if (ts - lastAnimPush >= drawInterval) {
      lastAnimPush = ts
      pendingSample = true
      refresh()
    }
  }

  const setupFxVao = (gl: any, vbo: WebGLBuffer, isWebGL2: boolean) => {
    const vao = isWebGL2 ? gl.createVertexArray() : vaoExt ? vaoExt.createVertexArrayOES() : null
    if (vao) bindVao(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
    const fStride = FX_FLOATS * 4
    const fPos = gl.getAttribLocation(fxProg!, 'aPos')
    const fCol = gl.getAttribLocation(fxProg!, 'aColor')
    const fFx = gl.getAttribLocation(fxProg!, 'aFx')
    if (fPos >= 0) { gl.enableVertexAttribArray(fPos); gl.vertexAttribPointer(fPos, 3, gl.FLOAT, false, fStride, 0) }
    if (fCol >= 0) { gl.enableVertexAttribArray(fCol); gl.vertexAttribPointer(fCol, 4, gl.FLOAT, false, fStride, 12) }
    if (fFx >= 0) { gl.enableVertexAttribArray(fFx); gl.vertexAttribPointer(fFx, 3, gl.FLOAT, false, fStride, 28) }
    return vao
  }

  const ensureGl = (gl: any): boolean => {
    if (!gl || gl.isContextLost?.()) return false
    if (glRef === gl && bldProg && bldVbo) return true
    try {
      glRef = gl
      bldProg = createProgram(gl, BLD_VERT_SRC, BLD_FRAG_SRC)
      fxProg = createProgram(gl, FX_VERT_SRC, FX_FRAG_SRC)
      if (!bldProg) return false

      uMVP = gl.getUniformLocation(bldProg, 'uMVP')
      uHeightScale = gl.getUniformLocation(bldProg, 'uHeightScale')
      uParkHeightScale = gl.getUniformLocation(bldProg, 'uParkHeightScale')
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
      uBldZoomLoc = gl.getUniformLocation(bldProg, 'uZoom')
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

      if (fxProg) {
        underlayFxVbo = gl.createBuffer()
        overlayFxVbo = gl.createBuffer()
        if (underlayFxVbo) underlayFxVao = setupFxVao(gl, underlayFxVbo, isWebGL2)
        if (overlayFxVbo) overlayFxVao = setupFxVao(gl, overlayFxVbo, isWebGL2)
      }

      if (bldVao || underlayFxVao || overlayFxVao) bindVao(prevVao)
      gl.bindBuffer(gl.ARRAY_BUFFER, prevBuf)

      rebuildFxGeometry(isDark, true)
      resume()
      return true
    } catch {
      return false
    }
  }

  const withGlState = (gl: any, fn: () => void) => {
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
      gl.colorMask(true, true, true, true)
      gl.disable(gl.STENCIL_TEST)
      gl.disable(gl.SCISSOR_TEST)
      gl.disable(gl.CULL_FACE)
      gl.enable(gl.DEPTH_TEST)
      gl.depthFunc(gl.LEQUAL)
      gl.depthMask(true)
      gl.clearDepth(1.0)
      gl.clear(gl.DEPTH_BUFFER_BIT)
      fn()
    } catch {
      /* 忽略单帧渲染异常，并在 finally 中严格复原状态 */
    } finally {
      gl.depthMask(true)
      gl.clearDepth(1.0)
      gl.clear(gl.DEPTH_BUFFER_BIT)
      gl.clearDepth(prevClearDepth)

      if (bldVao || underlayFxVao || overlayFxVao) bindVao(prevVao)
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
  }

  const bindBldProgram = (gl: any, mvp: Float32Array, zoom: number, pitch: number) => {
    const baseScale = Math.max(1.0, Math.min(14.0, 12.0 * Math.pow(2, (11.0 - zoom) * 0.75)))
    const heightScale = pitch < 4 ? 0.25 : baseScale
    // 2D/正射俯瞰（pitch < 4）保持 parkHeightScale = 1.0，杜绝跨河石拱桥、凉亭与栈道沉入 1.36m 水面之下
    const parkHeightScale = pitch < 4 ? 1.0 : Math.max(1.0, Math.min(2.6, 1.0 + Math.max(0, 14.8 - zoom) * 0.35))

    gl.useProgram(bldProg)
    if (bldVao) {
      bindVao(bldVao)
    } else {
      gl.bindBuffer(gl.ARRAY_BUFFER, bldVbo)
      const bStride = FLOATS_PER_VERT * 4
      const aPos = gl.getAttribLocation(bldProg!, 'aPos')
      const aNorm = gl.getAttribLocation(bldProg!, 'aNorm')
      const aMeta = gl.getAttribLocation(bldProg!, 'aMeta')
      if (aPos >= 0) { gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, bStride, 0) }
      if (aNorm >= 0) { gl.enableVertexAttribArray(aNorm); gl.vertexAttribPointer(aNorm, 3, gl.FLOAT, false, bStride, 12) }
      if (aMeta >= 0) { gl.enableVertexAttribArray(aMeta); gl.vertexAttribPointer(aMeta, 3, gl.FLOAT, false, bStride, 24) }
    }

    gl.uniformMatrix4fv(uMVP, false, mvp)
    gl.uniform1f(uHeightScale, heightScale)
    if (uParkHeightScale) gl.uniform1f(uParkHeightScale, parkHeightScale)
    gl.uniform1f(uDarkLoc, isDark ? 1 : 0)
    gl.uniform1f(uFogAmountLoc, fogAmount)
    gl.uniform1f(uOpacityLoc, 1.0)
    gl.uniform1fv(uTownStateLoc, townStates)
    gl.uniform1f(uHasSelLoc, hasSelection)
    gl.uniform1f(uFocusedBuildingLoc, 0)
    if (uBldTimeLoc) gl.uniform1f(uBldTimeLoc, (performance.now() - startTime) * 0.001)
    if (uBldZoomLoc) gl.uniform1f(uBldZoomLoc, zoom)
    if (uWaveOriginLoc) gl.uniform2f(uWaveOriginLoc, hqWorld[0], hqWorld[1])
    const waveElapsed = performance.now() - waveStartTime
    const waveOngoing = waveElapsed >= 0 && waveElapsed < WAVE_DURATION_MS
    if (uWaveActiveLoc) gl.uniform1f(uWaveActiveLoc, waveOngoing ? 1.0 : 0.0)
    if (uWaveRadiusLoc) {
      const raw = Math.min(1, Math.max(0, waveElapsed / WAVE_DURATION_MS))
      const eased = 1 - Math.pow(1 - raw, 1.85)
      gl.uniform1f(uWaveRadiusLoc, -300 + eased * 24000)
    }
    return heightScale
  }

  const drawFxBuffer = (
    gl: any,
    mvp: Float32Array,
    zoom: number,
    pitch: number,
    vbo: WebGLBuffer | null,
    vao: any,
    data: Float32Array,
    vertCount: number,
    isDirty: boolean,
    clearDirty: () => void,
  ) => {
    if (!fxProg || !vbo || vertCount <= 0) return
    gl.enable(gl.BLEND)
    gl.blendEquation(gl.FUNC_ADD)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    if (isDirty) {
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW)
      clearDirty()
    }
    const fxZScale = pitch < 4 ? 0.12 : Math.max(0.35, Math.min(3.4, 2.5 * Math.pow(2, (11.2 - zoom) * 0.42)))
    const elapsed = (performance.now() - startTime) * 0.001

    gl.useProgram(fxProg)
    if (vao) {
      bindVao(vao)
    } else {
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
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
    gl.drawArrays(gl.TRIANGLES, 0, vertCount)
    gl.depthMask(true)
  }

  // ── 底层 GLCustomLayer（zIndex: 18，严格位于 AMap.Buildings zIndex=24 之下） ──
  // 负责：草岸/公园/湖泊/活水河流、县界贴地光圈/流光带、县纪委准星、地面波纹，以及宏观轮廓楼群（z14.2→15.2 深度预通平滑淡出）
  const layer = new AMap.GLCustomLayer({
    zIndex: 18,
    visible: true,
    init: (gl: any) => { ensureGl(gl) },
    render: (glArg?: any) => {
      const gl = glArg || glRef
      if (!ensureGl(gl)) return

      const mvp = customCoords.getMVPMatrix?.() || buildMvpFromCamera(customCoords.getCameraParams?.(), gl)
      if (!mvp || !Number.isFinite(mvp[0])) return

      const zoom = Number(map.getZoom?.() || 11)
      const pitch = Number(map.getPitch?.() || 0)

      // 宏观楼群与宏观行道树在 zoom <= 13.8 保持 100% 实色，13.8→14.5 丝滑让位给高德 1:1 实景分层楼宇
      const macroOpacity = (visible && macroBuildingsVisible && hqEndVert > 0)
        ? (zoom <= 13.8 ? 1.0 : zoom >= 14.5 ? 0.0 : (14.5 - zoom) / 0.7)
        : 0.0
      const drawUnderlayFx = Boolean(fxProg && underlayFxVbo && underlayFxVertCount > 0)
      if (!drawUnderlayFx && macroOpacity <= 0.02) return

      withGlState(gl, () => {
        if (drawUnderlayFx) {
          drawFxBuffer(gl, mvp, zoom, pitch, underlayFxVbo, underlayFxVao, underlayFxData, underlayFxVertCount, underlayFxDirty, () => { underlayFxDirty = false })
        }
        if (macroOpacity > 0.02 && hqEndVert > 0) {
          bindBldProgram(gl, mvp, zoom, pitch)
          if (macroOpacity >= 0.99) {
            gl.disable(gl.BLEND)
            gl.depthMask(true)
            gl.uniform1f(uOpacityLoc, 1.0)
            gl.drawArrays(gl.TRIANGLES, 0, hqEndVert)
          } else {
            // 双遍深度预通半透淡出：先写深度不写色，再等深混合着色，彻底消除半透楼体内部面 X 射线穿帮
            gl.disable(gl.BLEND)
            gl.colorMask(false, false, false, false)
            gl.depthMask(true)
            gl.depthFunc(gl.LEQUAL)
            gl.uniform1f(uOpacityLoc, 1.0)
            gl.drawArrays(gl.TRIANGLES, 0, hqEndVert)

            gl.colorMask(true, true, true, true)
            gl.depthMask(false)
            gl.depthFunc(gl.EQUAL)
            gl.enable(gl.BLEND)
            gl.blendEquation(gl.FUNC_ADD)
            gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
            gl.uniform1f(uOpacityLoc, macroOpacity)
            gl.drawArrays(gl.TRIANGLES, 0, hqEndVert)

            gl.depthFunc(gl.LEQUAL)
            gl.depthMask(true)
            gl.disable(gl.BLEND)
          }
        }
      })
    },
  })

  // ── 顶层 GLCustomLayer（zIndex: 30，严格位于 AMap.Buildings zIndex=24 之上） ──
  // 负责：真实 1:1 跨河桥/观景凉亭/亲水栈道/公园真树、聚焦红楼、县界立体浮雕墙与高空督办飞线
  const overlayLayer = new AMap.GLCustomLayer({
    zIndex: 30,
    visible: true,
    init: (gl: any) => { ensureGl(gl) },
    render: (glArg?: any) => {
      const gl = glArg || glRef
      if (!ensureGl(gl)) return

      const mvp = customCoords.getMVPMatrix?.() || buildMvpFromCamera(customCoords.getCameraParams?.(), gl)
      if (!mvp || !Number.isFinite(mvp[0])) return

      const zoom = Number(map.getZoom?.() || 11)
      const pitch = Number(map.getPitch?.() || 0)

      const drawParkModels = visible && totalBldVerts > hqEndVert
      const drawRealBuildings = visible && macroBuildingsVisible && zoom >= 14.4 && realBldEndVert > realBldStartVert
      const drawFocusedBuilding = visible && Boolean(focusedBuildingRange)
      const drawOverlayFx = Boolean(fxProg && overlayFxVbo && overlayFxVertCount > 0)
      if (!drawParkModels && !drawRealBuildings && !drawFocusedBuilding && !drawOverlayFx) return

      withGlState(gl, () => {
        if (drawParkModels || drawRealBuildings || drawFocusedBuilding) {
          gl.disable(gl.BLEND)
          gl.depthMask(true)
          const heightScale = bindBldProgram(gl, mvp, zoom, pitch)
          if (drawRealBuildings) {
            // 高德 1:1 实景建筑严格保持 1.0 真实层高比例（与行道树、桥梁共享同一深度缓冲，遮挡严丝合缝）
            gl.uniform1f(uHeightScale, pitch < 4 ? 0.25 : 1.0)
            gl.uniform1f(uOpacityLoc, 1.0)
            gl.drawArrays(gl.TRIANGLES, realBldStartVert, realBldEndVert - realBldStartVert)
            gl.uniform1f(uHeightScale, heightScale)
          }
          if (drawParkModels) {
            gl.uniform1f(uOpacityLoc, 1.0)
            gl.drawArrays(gl.TRIANGLES, hqEndVert, totalBldVerts - hqEndVert)
          }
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
        if (drawOverlayFx) {
          drawFxBuffer(gl, mvp, zoom, pitch, overlayFxVbo, overlayFxVao, overlayFxData, overlayFxVertCount, overlayFxDirty, () => { overlayFxDirty = false })
        }
      })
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
    overlayLayer,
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
      if (!rebuildFxGeometry(isDark)) return
      syncAnimLoop()
      refresh()
    },
    setTownStates(selectedId: string, highIds: Set<string>) {
      updateTownStatesOnly(selectedId, highIds)
      refresh()
    },
    sync(dark: boolean, fog: number, selectedId: string, highIds: Set<string>, v: boolean, showMacro = v) {
      const darkChanged = isDark !== dark
      isDark = dark
      fogAmount = fog
      visible = v
      macroBuildingsVisible = showMacro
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
          if (underlayFxVbo) glRef.deleteBuffer(underlayFxVbo)
          if (overlayFxVbo) glRef.deleteBuffer(overlayFxVbo)
          if (bldProg) glRef.deleteProgram(bldProg)
          if (fxProg) glRef.deleteProgram(fxProg)
          const delVao = (v: any) => {
            if (!v) return
            if (typeof glRef.deleteVertexArray === 'function') glRef.deleteVertexArray(v)
            else if (vaoExt) vaoExt.deleteVertexArrayOES(v)
          }
          delVao(bldVao)
          delVao(underlayFxVao)
          delVao(overlayFxVao)
        }
      } catch { /* noop */ }
      bldProg = null; fxProg = null; bldVbo = null; underlayFxVbo = null; overlayFxVbo = null
      bldVao = null; underlayFxVao = null; overlayFxVao = null; glRef = null
    },
  }
}
