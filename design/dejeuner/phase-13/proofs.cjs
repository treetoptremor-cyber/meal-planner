// Run from this folder with the repository's Playwright and Sharp dependencies.
const {chromium}=require('playwright')
const sharp=require('sharp')
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')
;(async()=>{
 const browser=await chromium.launch()
 try{
 const page=await browser.newPage({viewport:{width:1000,height:1080},deviceScaleFactor:1})
 const errors=[]
 page.on('pageerror',err=>errors.push(err.message))
 await page.goto(pathToFileURL(path.resolve(__dirname,'Review.html')).href)
 const examples=await page.evaluate(()=>Object.fromEntries(Object.entries(examples).map(([group,v])=>[group,Object.fromEntries(Object.entries(v).map(([k,[t]])=>[k,t]))])))
 let index='# Déjeuner · Phase 13 proofs\n\n[Interactive review](Review.html) · [Design notes](README.md)\n\nUse the example name to open its walkthrough. Each image shows one viewport. Longer lists scroll.\n'
 for(const [group,rows] of Object.entries(examples)){
  index+='\n## '+group+'\n\n| Example | 390 × 844 | 780 × 844 |\n|---|---|---|\n'
  for(const [k,label] of Object.entries(rows)){
   index+='| ['+label+'](Review.html#'+k+') | [Phone](Screens/'+k+'.webp) | [Notebook](Screens/Notebook-'+k+'.webp) |\n'
   if(process.argv.length>2&&!process.argv.slice(2).includes(k))continue
   for(const width of [390,780]){
    const stats=await page.evaluate(async ({k,width})=>{
     wide=width===780
     reset(k)
     await document.fonts.ready
     await Promise.all(Array.from(document.images,x=>x.decode()))
     drawAfterLoad()
     function drawAfterLoad(){
      const focus=document.querySelector('.mealHead[aria-expanded=true]')
      if(focus)scrollToElement(focus,'.scroll')
      if(state.stockView)scrollToElement(document.querySelector(state.overlay==='amount'?'[data-do="level:7"]':'#basics'),'.scroll')
      if(k==='more'){const r=document.querySelector(wide?'.matches':'.tray');r.scrollTop=r.scrollHeight}
     }
     return Array.from(document.querySelectorAll('.scroll,.sheet,.tray,.matches,footer,.result,.tools,.row,.chips,.segment')).flatMap(x=>x.scrollWidth>x.clientWidth+1?['Overflow '+x.className+' '+(x.scrollWidth-x.clientWidth)]:x.scrollHeight>x.clientHeight+2&&x.matches('.scroll,.matches,.tray')?[x.className+' +'+(x.scrollHeight-x.clientHeight)]:[])
    },{k,width})
    if(stats.length)console.log(k,width,...stats)
    assert(!stats.some(x=>x.startsWith('Overflow')),k+' horizontal overflow')
    const shot=await page.locator('#book').screenshot({animations:'disabled'})
    const out=path.join(__dirname,'Screens',(width===780?'Notebook-':'')+k+'.webp')
    const meta=await sharp(shot).webp({quality:92,smartSubsample:true}).toFile(out)
    assert.equal(meta.width,width);assert.equal(meta.height,844)
   }
  }
 }
 if(process.argv.length===2)fs.writeFileSync(path.join(__dirname,'Proof-index.md'),index)
 assert.deepEqual(errors,[])
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
