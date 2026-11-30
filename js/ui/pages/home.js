import { $ } from './shared.js';

/** Step 1 · Introduction: draws the hand-wobbled ripples behind the hero text. */
export function setupHome() {
// Hand-wobbled ripples behind the introduction
(function(){ let out=''; const cx=300, cy=300;
  for(let r=0;r<11;r++){ const R0=30+r*26; let d='';
    for(let i=0;i<=72;i++){ const t=i/72*Math.PI*2, k=1+.06*Math.sin(t*3+r*.7)+.04*Math.sin(t*5-r*1.3)+.02*Math.sin(t*9+r);
      d+=(i?'L':'M')+(cx+Math.cos(t)*R0*k+r*3).toFixed(1)+' '+(cy+Math.sin(t)*R0*k*.92).toFixed(1); }
    out+=`<path d="${d}Z" style="stroke:${r===6?'var(--accent)':'currentColor'}" stroke-width="${r===6?1.8:1}" opacity="${(.9-r*.05).toFixed(2)}"/>`; }
  $('ripples').innerHTML=out; })();
}
