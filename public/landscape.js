// Original contour drawing. All paths scale with the same viewBox.
(()=>{
  const svg = document.querySelector('#terrain');
  const defs = `<defs>
    <linearGradient id="fade"><stop stop-color="white" stop-opacity="0"/><stop offset=".24" stop-color="white"/></linearGradient>
    <mask id="edge"><rect width="870" height="530" fill="url(#fade)"/></mask>
    <linearGradient id="sun" x2="0" y2="1"><stop stop-color="#ed8b50"/><stop offset="1" stop-color="#ffdda0"/></linearGradient>
    <pattern id="grain" width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".62" fill="#19614b" opacity=".28"/></pattern>
  </defs>`;
  const paths=[];
  const line=(d,c,w,alpha,dash='')=>`<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" opacity="${alpha}" stroke-dasharray="${dash}"/>`;
  paths.push('<g mask="url(#edge)"><circle cx="523" cy="238" r="198" fill="url(#grain)"/>');
  for(const r of [222,198,163]) paths.push(`<circle cx="523" cy="238" r="${r}" stroke="#91ae97" stroke-width=".8" fill="none" stroke-dasharray="${r===222?'3 6':'none'}"/>`);
  paths.push('<circle cx="523" cy="238" r="129" fill="url(#sun)"/>');
  for(let k=0;k<23;k++) paths.push(line(`M389 ${241+5*k}h268`,'#fff4d9',k/12,.88));
  const hills=[
    ['#dae2c7','#7a9c80',x=>305+42*Math.sin(x/104)+20*Math.cos(x/56)-.06*x],
    ['#b7ceaf','#548b72',x=>330+56*Math.cos(x/94)+13*Math.sin(x/55)-.04*x],
    ['#7fa993','#386e5c',x=>344+64*Math.sin(x/80+1.28)-.02*x],
    ['#357964','#a7c8a9',x=>441+80*Math.sin(x/118-2.7)-.09*x],
    ['#0d4939','#a4cc99',x=>475+54*Math.cos(x/126+1.5)-.085*x]
  ];
  for(const [i,[fill,ink,curve]] of hills.entries()){
    const ridge=offset=>{
      let d='';
      for(let x=-10;x<=880;x+=5){
        const y=curve(x+offset*.36)+offset+3*Math.sin(x/31+offset/36);
        d+=(d?'L':'M')+x+','+y.toFixed(1);
      }
      return d;
    };
    paths.push(`<path d="${ridge(0)}V560H-10Z" fill="${fill}"/>`);
    for(let j=0;j<64;j++) paths.push(line(ridge(j*4.6),ink,.9,i<3?.48:.58));
  }
  paths.push(line('M160 399 C318 346 331 221 469 236 S628 272 773 86','#164f3e',2,1));
  paths.push(line('M773 86v332 M469 236v186 M277 332v111','#164f3e',1,.65,'4 5'));
  for(const [x,y] of [[277,332],[469,236],[639,226],[773,86]]){
    paths.push(`<circle cx="${x}" cy="${y}" r="7" stroke="#164f3e" stroke-width="2" fill="#fbf8e9"/><circle cx="${x}" cy="${y}" r="3" fill="#164f3e"/>`);
  }
  paths.push('</g>');
  svg.innerHTML=defs+paths.join('');
})();
