// Design reference. Local, synchronous, no recipe fetches or AI calls.
const table = require('./paintings.json')
const clean = value => String(value ?? '').normalize('NFKD').replace(/\p{M}/gu,'')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()
const patterns = table.keywords.map(([pair, terms]) => [pair, terms.split('|').map(t=>' '+clean(t)+' ')])
const lookup = (map, key) => Object.hasOwn(map,key) ? map[key] : null
function mainIngredient(r) {
  if (r.mainIngredient?.trim()) return r.mainIngredient
  let weight = 0, winner = ''
  for (const {name, grams} of r.ingredients || []) {
    const n = clean(name)
    if (!n || /^(?:water|ice|salt|sea salt|kosher salt|pepper|black pepper|oil|olive oil|extra virgin olive oil|vegetable oil|cooking oil|stock|broth)$/.test(n)) continue
    if (Number.isFinite(grams) && grams > weight) { weight=grams; winner=name }
  }
  return winner
}
function pairFor(r) {
  const fixed = lookup(table.courseFirst,r.course)
  if (fixed) return fixed
  for (const field of [[r.title],r.tags || [],[mainIngredient(r)]]) {
    const strings = field.map(t=>' '+clean(t)+' ')
    const hit = patterns.find(([,terms]) => terms.some(term=>strings.some(s=>s.includes(term))))
    if (hit) return hit[0]
  }
  const type = lookup(table.mealType,r.slot) || Object.keys(table.mealType)
    .filter(t=>r.mealTypes?.includes(t)).map(t=>table.mealType[t])[0]
  return lookup(table.course,r.course) || type || table.fallback
}
function painting(recipe, previous) {
  const [first, second] = pairFor(recipe)
  return first === previous ? second : first
}
module.exports = {painting, pairFor}
if (require.main === module) {
  const assert=require('node:assert/strict')
  const fs=require('node:fs')
  for (const pair of [table.fallback,...table.keywords.map(k=>k[0]), ...[table.courseFirst,table.course,table.mealType].flatMap(Object.values)]) {
    assert.equal(pair.length,2)
    assert.notEqual(...pair)
    for (const id of pair) {
      assert.ok(table.art[id] && ![11,12,13,14].includes(id))
      assert.ok(fs.existsSync(__dirname+'/../art/'+id+'.webp'))
    }
  }
  const cases=[
    [{title:'Warm farro salad'},9], [{title:'Fish stew'},8],
    [{title:'House special',ingredients:[{name:'Water',grams:450},{name:'pork',grams:160},{name:'rice',grams:90}]},6],
    [{title:'Pear & honey toast'},4], [{title:'Trout en papillote'},10],
    [{title:'Radish & herb salad',course:'main'},3], [{title:'Chicken soup'},8],
    [{course:'bread',title:'Apple loaf'},5], [{title:'Lentil & radish bowl'},3],
    [{title:'Eggplant',slot:'lunch'},9], [{title:'BéEf stir-fry'},8],
    [{title:'Hamlet',tags:['fresh SALMON']},10], [{mainIngredient:'grilled chicken'},6],
    [{title:'Apple cider',course:'drink'},7], [{course:'other',mealTypes:['dinner','lunch']},9],
    [{course:'snack',slot:'dinner'},4], [{slot:'dinner',mealTypes:['breakfast']},8],
    [{course:'dressing',title:'Salad with pear'},2], [{},9]
  ]
  for(const [r,id] of cases) {assert.equal(painting(r),id); assert.notEqual(painting(r,id),id)}
  let last
  assert.deepEqual(['Cod','Trout','Tuna','Farro',''].map(title=>last=painting({title},last)),[10,9,10,9,8])
  console.log('Painting rules, alternates, asset references and adjacency passed.')
}
