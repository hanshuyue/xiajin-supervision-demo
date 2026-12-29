<script setup lang="ts">
import { towns } from '@/mock/geo'
import { REAL_GEO_BOUNDS as bounds, realTownCentersLngLat, realCountyOutlineLngLat, realInternalBordersLngLat, type LngLatPoint } from '@/mock/xiajin-boundaries'

const props = defineProps<{ exiting: boolean }>()
const delay = (i:number) => (props.exiting ? .08 + i*.018 : .55 + i*.046) + 's'

function project([lng,lat]: LngLatPoint) {
  return [Math.round((lng-bounds.minLng)*1320),Math.round((bounds.maxLat-lat)*1060)]
}
const path = (points: LngLatPoint[]) => 'M'+points.map(project).join('L')
const outline = path(realCountyOutlineLngLat)+'Z'
const borders = realInternalBordersLngLat.map(path).join(' ')
const nodes = towns.filter(t=>t.kind!=='开发区').map(t=>project(realTownCentersLngLat[t.id]!)).sort((a,b)=>a[0]-b[0])
// 同一路径同时用于弧线和运动轨迹，登录时汇聚，退出时沿原路返回。
function flight(x:number, y:number) {
  const lift = 36 + Math.abs(x-336)*.39
  const control = `Q${(336+x)/2} ${Math.min(y,199)-lift}`
  return props.exiting ? `M336 199 ${control} ${x} ${y}` : `M${x} ${y} ${control} 336 199`
}
</script>

<template>
  <svg class="atlas" :class="{ returning: exiting }" viewBox="-120 -100 912 540" aria-hidden="true">
    <defs>
      <linearGradient id="water" x2="0" y2="1">
        <stop stop-color="#a3ffe3" stop-opacity=".32"/><stop offset="1" stop-color="#0ebca8" stop-opacity=".09"/>
      </linearGradient>
      <radialGradient id="spark">
        <stop stop-color="#fff"/><stop offset=".12" stop-color="#ffeaaa"/><stop offset=".36" stop-color="#ffce69" stop-opacity=".55"/><stop offset="1" stop-color="#ffbf58" stop-opacity="0"/>
      </radialGradient>
      <clipPath id="districtClip"><path :d="outline"/></clipPath>
      <linearGradient id="sweep">
        <stop stop-color="#8cffe2" stop-opacity="0"/>
        <stop offset=".86" stop-color="#a6ffea" stop-opacity=".4"/>
        <stop offset=".91" stop-color="#fffad4" stop-opacity=".85"/>
        <stop offset=".93" stop-color="#dafff5" stop-opacity=".22"/>
        <stop offset="1" stop-color="#bbfff5" stop-opacity="0"/>
      </linearGradient>
      <pattern id="mesh"  width="5" height="5" patternUnits="userSpaceOnUse">
        <circle cx="2" cy="2" r=".84" fill="#a5ffe5" opacity=".43"/>
      </pattern>
    </defs>
    <g class="orbit" fill="none" stroke="#efd699">
      <ellipse v-for="i in 4" :key="i" cx="335" cy="199" :rx="390+14*i" :ry="169+8*i" :opacity=".55-i*.09" :stroke-dasharray="i===2?'1 5':'none'"/>
      <ellipse class="spin" cx="335" cy="199" rx="404" ry="177" pathLength="100" stroke-dasharray="12 38" stroke-width="2"/>
    </g>
    <g class="land">
      <path v-for="i in 5" :key="i" :d="outline" :transform="'translate(0 '+i*3+')'" fill="none" stroke="#8bfde1" :opacity=".28-i*.035"/>
      <path :d="outline" fill="url(#water)"/>
      <path :d="outline" fill="url(#mesh)"/>
      <path :d="borders" fill="none" stroke="#b6fff3" opacity=".53"/>
    </g>
    <g clip-path="url(#districtClip)">
      <rect class="scan" x="-210" y="-20" width="190" height="390" fill="url(#sweep)"/>
      <g transform="translate(336 199)">
        <ellipse v-for="i in 3" :key="i" rx="60" ry="34" class="echo" fill="none" stroke="#acfde4"
          vector-effect="non-scaling-stroke" :style="{animationDelay:(.35+i*.43)+'s'}"/>
      </g>
    </g>
    <path class="trace"  :d="outline" fill="none" stroke="#ffe5a6" stroke-width="2" pathLength="1"/>
    <g v-for="([x,y],i) in nodes" :key="i" :style="{'--delay':delay(i)}">
      <path class="arc" :d="flight(x,y)" pathLength="1" stroke="#ffe8af" stroke-opacity=".5" fill="none"/>
      <path class="tail" :d="flight(x,y)" pathLength="1" stroke="#ffefbd" stroke-width="2.2" stroke-linecap="round" fill="none"/>
      <g opacity="0">
        <circle r="11" fill="url(#spark)"/>
        <circle r="2.2" fill="#fffde2"/>
        <animateMotion :path="flight(x,y)" :begin="delay(i)" :dur="exiting ? '.65s' : '.84s'" :repeatCount="exiting ? '1' : 'indefinite'" />
        <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.08;0.9;1" :begin="delay(i)" :dur="exiting ? '.65s' : '.84s'" :repeatCount="exiting ? '1' : 'indefinite'" />
      </g>
      <g :transform="'translate('+x+' '+y+')'">
        <g class="node">
          <circle r="19" fill="url(#spark)"/>
          <circle r="3.4" fill="#fffae2"/>
          <path d="M0 0V-20" stroke="#ffeca7"/>
        </g>
      </g>
    </g>
    <g transform="translate(336 199)">
      <g class="heart">
        <ellipse rx="46" ry="19" stroke="#ffebae" fill="none"/>
        <ellipse rx="30" ry="12" stroke="#ffebae" fill="none"/>
        <circle r="54" fill="url(#spark)">
          <animate v-if="!exiting" attributeName="r" values="32;58;41;84;44;120" begin=".8s" dur="1.5s" fill="freeze"/>
        </circle>
        <ellipse rx="188" ry="5" fill="url(#spark)"/>
      </g>
    </g>
  </svg>
</template>

<style scoped>
.atlas {position:absolute;width:min(94vw,107vh);left:50%;top:63%;overflow:visible;transform:translate(-50%,-50%);animation:rise 2.28s both}
.orbit,.land {animation:surface 1s .24s both}
.trace,.arc {stroke-dasharray:1;animation:draw 1.1s .25s both;filter:drop-shadow(0 0 5px #ffde89)}
.arc {animation:draw .84s var(--delay) both;filter:none}
.scan {animation:scan 1.66s .24s both}
.tail {stroke-dasharray:.07 .93;animation:flight .84s linear var(--delay) infinite both}
.echo {animation:echo 1.32s ease-out infinite both}
.returning {animation:recede 1.5s both}
.returning .orbit,.returning .land {animation:surface .65s .61s reverse both}
.returning .trace {animation:draw .84s .48s reverse both}
.returning .arc {animation:draw .55s calc(var(--delay) + .44s) reverse both}
.returning .tail {animation:flight .65s linear var(--delay) both}
.returning .node {animation:ignite .46s calc(var(--delay) + .42s) reverse both}
.returning .heart {animation:ignite .75s reverse both}
.returning .scan,.returning .echo {display:none}
.returning .spin {animation-direction:reverse}
@keyframes recede {
  0%{opacity:0;transform:translate(-50%,-50%) scale(1.36)}
  22%{opacity:1;transform:translate(-50%,-50%) scale(1.04)}
  58%{opacity:1;transform:translate(-50%,-50%) perspective(900px) rotateX(9deg) scale(.96)}
  100%{opacity:0;transform:translate(-50%,-26%) perspective(900px) rotateX(58deg) scale(.68)}
}
@keyframes flight {0%{stroke-dashoffset:.07;opacity:0}15%,85%{opacity:.95}100%{stroke-dashoffset:-.93;opacity:0}}
@keyframes echo {from{opacity:.9;transform:scale(.15)}to{opacity:0;transform:scale(6)}}
@keyframes scan {to{transform:translateX(970px)}}
.node {animation:ignite .62s var(--delay) both}
.spin {animation:orbit 4s linear infinite;filter:drop-shadow(0 0 5px #fff3bd)}
.heart {animation:ignite .7s .7s both}
@keyframes orbit {to{stroke-dashoffset:-50}}
@keyframes surface {from{opacity:0}}
@keyframes draw {from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
@keyframes ignite {0%{opacity:0;transform:scale(.1)}60%{opacity:1;transform:scale(1.4)}100%{opacity:1;transform:scale(1)}}
@keyframes rise {
  0%,12%{opacity:0;transform:translate(-50%,-32%) perspective(900px) rotateX(58deg) rotateZ(-12deg) scale(.72)}
  53%{opacity:1;transform:translate(-50%,-50%) perspective(900px) rotateX(14deg) rotateZ(-3deg) scale(.94)}
  83%{transform:translate(-50%,-50%) scale(1.02)}
  100%{transform:translate(-50%,-50%) scale(1.21)}
}
@media(max-aspect-ratio:4/5){.atlas{top:57%}}
</style>
