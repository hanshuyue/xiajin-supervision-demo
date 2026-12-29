<script setup lang="ts">
import { outline, borders, nodes } from './loginGeometry'
const routes = nodes.filter((_,i)=>i%2===0).map(([x,y]) =>
  `M336 199 Q${(336+x)/2} ${Math.min(y,199)-45-Math.abs(x-336)*.32} ${x} ${y}`)
</script>

<template>
  <svg class="projection" viewBox="-125 -110 922 640" aria-hidden="true" fill="none">
    <defs>
      <linearGradient id="jadeLand" x2=".25" y2="1">
        <stop stop-color="#defef4" stop-opacity=".85"/>
        <stop offset=".52" stop-color="#49c7ba" stop-opacity=".54"/>
        <stop offset="1" stop-color="#02675f" stop-opacity=".76"/>
      </linearGradient>
      <radialGradient id="jadeLight">
        <stop stop-color="#faffdd"/><stop offset=".3" stop-color="#84fff0" stop-opacity=".8"/>
        <stop offset="1" stop-color="#67ffdf" stop-opacity="0"/>
      </radialGradient>
      <pattern id="jadeGrid" width="12" height="12" patternUnits="userSpaceOnUse">
        <circle cx="6" cy="6" r="1.35" fill="#f1ffef"/>
      </pattern>
      <path id="jadeEdge" :d="outline"/>
    </defs>
    <ellipse cx="336" cy="314" rx="435" ry="170" fill="url(#jadeLight)" opacity=".57"/>
    <g stroke="#14766e" opacity=".65">
      <ellipse cx="336" cy="304" rx="415" ry="149"/>
      <ellipse cx="336" cy="304" rx="436" ry="160" stroke-dasharray="1 7" stroke-width="5"/>
      <ellipse class="arc" cx="336" cy="304" rx="417" ry="150" stroke="#fffcea" stroke-width="4" pathLength="100" stroke-dasharray="16 8 2 24"/>
    </g>
    <g transform="translate(0 65) scale(1 .83)">
      <use href="#jadeEdge" y="16" fill="#08554e" opacity=".3"/>
      <use href="#jadeEdge" y="8" stroke="#047568" stroke-width="3" opacity=".65"/>
      <use href="#jadeEdge" fill="url(#jadeLand)" stroke="#08736b" stroke-width="3"/>
      <use href="#jadeEdge" fill="url(#jadeGrid)" stroke="#ebfff0" stroke-width="1.65" opacity=".78"/>
      <path :d="borders" stroke="#eafff7" stroke-width="2"/>
      <g v-for="(d,i) in routes" :key="i">
        <path :d="d" stroke="#006e65" stroke-width="2" opacity=".68"/>
        <path class="packet" :d="d" pathLength="100" stroke="#fffbd0" stroke-linecap="round" stroke-width="4" stroke-dasharray="10 100" :style="{animationDelay:-i*.67+'s'}"/>
      </g>
      <g v-for="([x,y],i) in nodes" :key="i">
        <circle :cx="x" :cy="y" r="6" fill="#08786c" stroke="#fffce0" stroke-width="2.6"/>
      </g>
      <circle cx="336" cy="199" r="54" fill="url(#jadeLight)"/>
      <circle class="pulse" cx="336" cy="199" r="27" stroke="#fff8cb" stroke-width="3"/>
      <circle cx="336" cy="199" r="10" fill="#e5a144" stroke="#fffce6" stroke-width="4"/>
    </g>
  </svg>
</template>

<style scoped>
.projection{position:absolute;pointer-events:none;left:38%;top:71%;width:min(39vw,62vh);transform:translate(-50%,-50%);opacity:.84}
@media(max-width:900px),(max-height:560px){.projection{display:none}}
@media(prefers-reduced-motion:no-preference){
  .arc{animation:orbit 32s linear infinite}
  .packet{animation:link 4.8s ease-in-out infinite}
  .pulse{transform-origin:336px 199px;animation:ripple 3.6s ease-out infinite}
  @keyframes orbit{to{stroke-dashoffset:-100}}
  @keyframes link{from{stroke-dashoffset:10}to{stroke-dashoffset:-100}}
  @keyframes ripple{from{transform:scale(.45)}to{transform:scale(1.8);opacity:0}}
}
</style>
