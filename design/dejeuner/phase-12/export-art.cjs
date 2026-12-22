// Run from this directory or the repo root. Source is a directory extracted from the original ZIP.
const fs = require('node:fs'), path = require('node:path'), sharp = require('sharp')
const [source, dest, count = 10] = process.argv.slice(2)
if (!source || !dest || !Number.isInteger(+count) || +count < 10) throw Error('Usage: node export-art.cjs Handoff NEW_DIRECTORY [dishCount]')
const out = name => path.join(dest,name)
const input = name => path.join(source,name)
async function run(){
  if (fs.readdirSync(dest).length) throw Error('Use an empty output folder for each export')
  for(const f of ['paper.svg','fleck.svg','Dejeuner/lift.svg',...fs.readdirSync(input('art')).filter(n=>/^(OFL-.*\.txt|.*\.woff2)$/.test(n)).map(n=>'art/'+n)])
    fs.copyFileSync(input(f), out(path.basename(f)))
  for (let i=1;i<=+count+5;i++) {
    const brush=i===+count+5, scene=i>+count&&!brush
    const n=brush?'paint':scene?10+i-count:i<=10?i:i+4
    const src=sharp(input('art/'+n+'.png'))
    const {width,height}=await src.metadata()
    if (!brush && !scene && width!==height) throw Error('Review non-square composition: '+n)
    if (!brush) src.resize({width:scene?1560:300,kernel:'lanczos3'})
    const info=await src.webp({quality:scene?85:90,effort:6,smartSubsample:true}).toFile(out(n+'.webp'))
    console.log(n,info.width,info.height,info.size)
  }
  const bytes=fs.readdirSync(dest).reduce((s,f)=>s+fs.statSync(out(f)).size,0)
  console.log(bytes,'bytes including fonts and licenses')
  if(bytes>=3000000) throw Error('Over 3 MB. Review quality and retest before publishing.')
}
run().catch(err=>{console.error(err);process.exitCode=1})
