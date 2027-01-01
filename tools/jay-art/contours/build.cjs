const fs=require('fs'),read=p=>fs.readFileSync(p,'utf8')
const art=Object.fromEntries(fs.readdirSync('Rigs').filter(n=>n.endsWith('.svg')).map(n=>[n.slice(0,-4),read('Rigs/'+n)]))
fs.writeFileSync('Jay-Rerig.html',read('viewer.html').replace('ARTWORK',()=>JSON.stringify(art)).replace('RIGCODE',()=>read('rig.js')))
