<script setup lang="ts">
defineProps<{transitionOnly?:boolean}>()
// 楼顶与远山交界点，使用底图的设计坐标。
const buildings = [
  [696,668,11,685],[711,674,9,690],[725,673,9,691],[738,666,11,693],
  [753,656,13,693],[770,671,11,690],[784,658,10,685],[797,665,8,682],
  [809,640,12,679],[825,662,9,679],[836,653,17,683],[857,669,11,688],
  [873,664,9,689],[886,654,14,685],[905,668,13,681],
] as const
// 按楼高生成倒影，水平短线随距离逐渐错开、变淡。
const glints=buildings.map(([x,y,w,end],i)=>{
  const rows=Math.round((end-y)*.38)+5
  return Array.from({length:rows},(_,j)=>{
    const offset=Math.sin(j*4.1+i)*(.6+j*.17)
    const length=w*(.66+.31*Math.cos(i*5+j*2))
    return `M${x+(w-length)/2+offset} ${798+j*3.2}h${length}`
  }).join(' ')
})
// 只取水面下方的小段原图，保持船体和岸线静止。
const waterBands=Array.from({length:16},(_,i)=>{
  const y=853+i*8
  return {top:y/992*100+'%',backgroundPosition:'center '+y/(992-9)*100+'%',
    animationDelay:-i*.83+'s',animationDuration:(4.7+i%4*.6)+'s',
    '--drift':(.7+i*.105)+'px'}
})
</script>
<template>
  <div class="lake" aria-hidden="true">
    <template v-if="!transitionOnly">
    <div class="bamboo"/>
    <div class="swallows"/>
    <div class="mist"/>
    <div class="mist low"/>
    <i v-for="(band,i) in waterBands" :key="i" class="water-band" :style="band"/>
    </template>
    <svg viewBox="0 0 1585 992" preserveAspectRatio="none" fill="none">
      <g class="skyline">
        <path d="M815 614V640M812 639V628H818V639" stroke="#42948b"/>
        <g v-for="([x,y,w,end],i) in buildings" :key="x" :style="{'--order':i}" class="tower">
          <path :d="`M${x} ${end} V${y} h${w} V${end}`" fill="#27877d55" stroke="#f0ffff" stroke-width="1.2"/>
          <path v-for="n in Math.floor((end-y-1)/5)" :key="n" :d="`M${x+2} ${y+n*5-1}h${w-4}`" stroke="#fcfffa" stroke-dasharray="1.6 2.1" :opacity="(n+i)%3===0?.36:.9" stroke-width="1.9"/>
        </g>
      </g>
      <defs>
        <linearGradient id="lake-silver" x1="0" y1="0" x2="0" y2="1">
          <stop stop-color="#f8ffff" stop-opacity=".96"/>
          <stop offset=".5" stop-color="#edffff" stop-opacity=".74"/>
          <stop offset="1" stop-color="#d8faff" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <g class="reflections" stroke="url(#lake-silver)" stroke-linecap="round" stroke-width="1.85">
        <path v-for="(d,i) in glints" :key="i" :d="d" :style="{animationDelay:-i*.73+'s'}"/>
        <path stroke-width="1.25" d="M596 860h18m39 0h22m-79 6h34m19 2h14m-32 6h17m-42 2h12m32 8h19m-65 5h34m-13 4h29m-60 6h14m19 6h34"/>
      </g>
      <g stroke="#f2ffff" stroke-width="1.4">
        <ellipse v-for="i in 3" :key="i" class="ripple" cx="640" cy="854" :rx="58+22*i" :ry="5+i*3" :style="{animationDelay:-i*2.4+'s'}"/>
      </g>
      <g stroke="#f6ffff" stroke-width="1.35" opacity=".95">
        <path v-for="i in 4" :key="i" :d="`M-25 ${840+i*9} C330 ${850+i*18} 360 ${1000-i*24} 730 ${906+i*3} S1050 ${1005-i*13} 1350 ${890+i*3} Q1500 ${821+i*10} 1620 ${825+i*11}`" :opacity=".38+i*.14"/>
        <path class="silver" pathLength="100" stroke-width="1.6" stroke-dasharray="6 42 1 51" d="M-25 858 C330 886 360 952 730 912 S1050 979 1350 896 Q1500 841 1620 847"/>
        <path class="silver dust" pathLength="100" stroke-linecap="round" stroke-dasharray=".03 1.8 .02 4.6 .01 2.8" d="M-25 857 C350 879 362 993 730 911 S1066 974 1350 895 Q1500 841 1620 853"/>
      </g>
    </svg>
  </div>
</template>
<style scoped>
.lake{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:-1;background:url('../assets/login/silver-lake.png') center/100% 100% no-repeat}
svg{width:100%;height:100%;position:absolute;inset:0}
.mist{position:absolute;left:20%;top:59%;width:63%;height:18%;background:radial-gradient(ellipse 45% 17% at 45% 56%,#fffdf5ac,transparent),radial-gradient(ellipse 38% 15% at 65% 68%,#f5ffff99,transparent)}
.skyline{opacity:.76}
.reflections{opacity:.52}
.water-band{display:none}
.low{top:66%;left:25%;height:10%;opacity:.45}
.ripple{opacity:.36;transform-origin:640px 854px}
@media(max-width:900px){.lake{width:max(100%,140vh);left:clamp(-23vh,calc(100% - 140vh),0px)}}
@media(prefers-reduced-motion:no-preference){
  .bamboo{width:32%;height:35%;background:url('../assets/login/silver-lake.png') left top/312.5% 285.714% no-repeat;mask-image:radial-gradient(ellipse 112% 110% at top left,black 81%,transparent 90%);transform-origin:0 0;animation:wind 8s ease-in-out infinite alternate}
  @media(max-width:900px){.bamboo{display:none}}
  @media(min-width:901px){
    .swallows{position:absolute;left:42%;top:34%;width:20%;height:17%;
      background:url('../assets/login/silver-lake.png') 52.5% 40.96386%/500% 588.235%;
      mask-image:radial-gradient(ellipse 49% 50% at 70% 36%,black 74%,transparent),radial-gradient(ellipse 42% 45% at 35% 67%,black 76%,transparent);
      animation:glide 13s ease-in-out alternate infinite}
  }
  .mist.low{animation:float 27s ease-in-out alternate-reverse infinite}
  .tower{animation:windows 5s calc(-.72s * var(--order)) ease-in-out alternate infinite}
  .panorama :is(.silver,.ripple,.reflections path){animation:none}
  .panorama .tower{animation:illuminate .55s calc(.035s * var(--order)) both}
  .reflections path{animation:shimmer 3.8s ease-in-out infinite alternate}
  .water-band{display:block;position:absolute;left:0;width:100%;height:calc(900% / 992);
    background:url('../assets/login/silver-lake.png') no-repeat;background-size:100% calc(99200% / 9);
    mask-image:linear-gradient(90deg,transparent 7%,black 14%,black 46%,transparent 62%);
    animation:drift ease-in-out infinite alternate}
  @keyframes drift{from{transform:translateX(calc(-1 * var(--drift)))}to{transform:translateX(var(--drift))}}
  @keyframes shimmer{from{opacity:.45;transform:translate(-1.4px,0)}to{opacity:1;transform:translate(1.4px,1px)}}
  @keyframes windows{from{opacity:.32}to{opacity:1}}
  @keyframes illuminate{from{opacity:.38}to{opacity:1}}
  @keyframes glide{0%{transform:translate(-1%,3%)}50%{transform:translate(1%,-1%)}100%{transform:translate(2%,-4%)}}
  .silver{animation:current 15s linear infinite}
  .dust{animation-duration:36s;stroke-width:1.65;opacity:.68}
  .mist{animation:float 19s ease-in-out infinite alternate}
  .ripple{animation:ring 7.2s linear infinite}
  @keyframes wind{0%{transform:skewX(-.7deg) rotate(.5deg)}45%{transform:skewX(.2deg) rotate(-.3deg)}100%{transform:skewX(-1.1deg) rotate(.85deg)}}
  @keyframes current{to{stroke-dashoffset:-100}}
  @keyframes float{from{transform:translateX(-17%);opacity:.25}to{transform:translateX(13%);opacity:.95}}
  @keyframes ring{0%{transform:scale(.55);opacity:0}32%{opacity:.55}100%{transform:scale(1.45);opacity:0}}
}
</style>
