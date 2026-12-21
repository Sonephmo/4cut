type Color = { r:number; g:number; b:number };

function distance(a:Color, b:Color) {
  return 2*(a.r-b.r)**2 + 3*(a.g-b.g)**2 + (a.b-b.b)**2;
}

// Saturate existing hues. Tint neutral areas with indigo shadows and peach highlights.
function ink({r,g,b}:Color) {
  const light = .299*r + .587*g + .114*b;
  const t = light/255;
  const tint = Math.max(0, 1 - (Math.max(r,g,b)-Math.min(r,g,b))/90);
  const contrast = 128 + (light-128)*1.12;
  return new Uint8ClampedArray([
    contrast + (r-light)*1.48 + tint*(18 + 42*t*t),
    contrast + (g-light)*1.48 - tint*24*Math.sin(Math.PI*t),
    contrast + (b-light)*1.48 + tint*(74 - 105*t),
  ]);
}

/** Learn a small print palette from this image, keeping soft alpha edges intact. */
export function posterize(pixels:Uint8ClampedArray):void {
  // Train on a 5-bit RGB histogram instead of iterating over megapixels each round.
  const key = (i:number) => (pixels[i]>>3)<<10 | (pixels[i+1]>>3)<<5 | pixels[i+2]>>3;
  const weights = new Float64Array(1<<15);
  for (let i=0; i<pixels.length; i+=4) weights[key(i)] += pixels[i+3];
  const bins = [];
  for (let id=0; id<weights.length; id++) {
    if (!weights[id]) continue;
    const r = (id>>10)*255/31, g = ((id>>5)&31)*255/31, b = (id&31)*255/31;
    bins.push({id, r, g, b, weight:weights[id], nearest:Infinity});
  }
  if (!bins.length) return;

  // Deterministic farthest-first seeds, weighted to avoid fitting isolated noise.
  const palette:Color[] = [bins.reduce((a,b)=>a.weight>=b.weight ? a : b)];
  while (palette.length < Math.min(10, bins.length)) {
    const last = palette[palette.length-1];
    let best = bins[0], score = -1;
    for (const bin of bins) {
      bin.nearest = Math.min(bin.nearest,distance(bin,last));
      const value = bin.nearest * Math.sqrt(bin.weight);
      if (value>score) { best=bin; score=value; }
    }
    palette.push(best);
  }

  const lookup = new Uint8Array(weights.length);
  for (let round=0; round<=6; round++) {
    const sums = palette.map(()=>({r:0,g:0,b:0,weight:0}));
    for (const bin of bins) {
      let best=0, nearest=Infinity;
      for (let k=0; k<palette.length; k++) {
        const d = distance(bin,palette[k]);
        if (d<nearest) { nearest=d; best=k; }
      }
      lookup[bin.id]=best;
      const s = sums[best];
      s.r += bin.r*bin.weight; s.g += bin.g*bin.weight; s.b += bin.b*bin.weight;
      s.weight += bin.weight;
    }
    if (round===6) break;
    sums.forEach(({r,g,b,weight},k)=>{
      if (weight) palette[k]={r:r/weight, g:g/weight, b:b/weight};
    });
  }
  const inks = palette.map(ink);
  for (let i=0; i<pixels.length; i+=4) {
    if (!pixels[i+3]) continue;
    const rgb=inks[lookup[key(i)]];
    pixels[i]=rgb[0]; pixels[i+1]=rgb[1]; pixels[i+2]=rgb[2];
  }
}
