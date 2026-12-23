// Offline, illustrative fixtures. Opening a named example resets the walkthrough.
const examples = {
  'Quick recipe':{
    ask:['Quick recipe','Type an example and choose Find. This offline review uses sample dishes. Choose Three matches for the complete example.'],
    results:['Three matches','Remove a chip to refine the list. Open a dish or put it on the plan.'],
    more:['Show more · ten matches','The end of the ten-dish list. Scroll up for earlier matches.'],
    noDrink:['No drink pairing','The writing link follows the last result directly.'],
    weak:['Weak match','The closest dish uses one of three foods. Writing becomes the main action.'],
    empty:['Nothing found · with a drink','A library drink can still match even when no dish does.'],
    none:['Nothing found · no drink','Without a pairing, the action follows the explanation.'],
    written:['Written dish','Only a newly written recipe can be saved. Try Write another.'],
    saved:['Saved to library','Saving leaves the dish available to open and plan.'],
    open:['Open a recipe','The painting follows the dish into the recipe.'],
    add:['Add to plan · main','Pick a day and meal. Review the meal that will be replaced before confirming.'],
    drink:['To drink · open','A pairing opens a regular library recipe.'],
    extra:['Add to plan · extra','A drink is added alongside the meal.'],
    reading:['Reading your ask','Keep the original request visible while waiting.'],
    failed:['Couldn’t read · retry','Try again keeps the draft.'],
    loosened:['Filters loosened','Name the preference that changed. Keep the original request and exclusions visible.'],
    allergy:['Allergy notice','The household rule remains in force even if the request changes.'],
    offTopic:['Not about food','Offer a concrete example and leave the field editable.'],
    limit:['Daily AI limit','Keep library matches, opening and planning available.']
  },
  'Planning':{
    today:['Today · action bars','One page has both actions. Open the notebook to see the two actions split by purpose.'],
    week:['This Week · Re-plan week','Re-plan sits beside the week heading, above the dated list.'],
    ahead:['Start ahead · meal day','Compare the day-before reminder on Today with the timed note on the meal itself.'],
    meal:['Open meal','Expand for servings, method, actions and ingredients.'],
    swap:['Swap · ranked list','Tap any eligible row to swap immediately. The strongest match is first.'],
    replan:['Keep any of these?','Only upcoming meals need a decision. None are checked to start.'],
    keep:['Keep two meals','The count updates as you tick meals. The request belongs to this week.'],
    planning:['Plan my week','A weekly request is separate from adding groceries. Try removing a chip.'],
    days:['Cooking days','Change the pace of a day without excluding recipes.'],
    diet:['Soft diet','The interpretation follows the editable preference.']
  },
  'Pantry & navigation':{
    basics:['Kitchen basics · first visit','Skip is always available. Add to pantry becomes active with the first selection.'],
    picked:['Kitchen basics · selected','The check and fill both indicate selection.'],
    pantry:['Pantry · shelf','Basics live just below the shelf. Jump there from the tools row.'],
    measured:['Basics · measured item','An exact amount opens for editing. It never cycles through stock levels.'],
    stock:['Basics · four states','Tap a row to cycle stock, or add an unlisted staple. Measured food opens its editor.'],
    shopping:['Shopping List','On the open notebook the list stays beside Pantry.'],
    menu:['Menu · Shopping List','Shopping List stays directly below Pantry.']
  }
}
const $=s=>document.querySelector(s)
const catalog=Object.assign({},...Object.values(examples)), keys=Object.keys(catalog)
$('#screen').innerHTML=Object.entries(examples).map(([group,rows])=>`<optgroup label="${group}">${Object.entries(rows).map(([id,[label]])=>`<option value="${id}">${label}</option>`).join('')}</optgroup>`).join('')
const escapeText=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const paths={
  menu:'M2 6h20M2 12h20M2 18h14', book:'M12 6C9 3.7 5 3.7 1.8 4.5v15C5 18.7 9 18.7 12 21c3-2.3 7-2.3 10.2-1.5v-15C19 3.7 15 3.7 12 6Zm0 0v15M17 4.2v7l1.7-1.6 1.5 1.6v-7',
  next:'M9 5l7 7-7 7',prev:'M15 5l-7 7 7 7',down:'M4 8.5l8 8 8-8',arrow:'M3 12h18M14 5l7 7-7 7',close:'M5 5l14 14M19 5L5 19',check:'M4 12.5l5 5L20 6.5',
  quick:'M2 12.4h15.5c-.6 4.5-3.4 7.2-7.8 7.2-4.1 0-7-2.8-7.7-7.2Zm5 8h5.6M16.7 14l5.4-5.3M5.6 9c-2.4-2.2 1.8-3 0-5.4m5 5.4c-2.4-2.2 1.8-3 0-5.4',
  basket:'M2 10h20l-2.5 10H4.5L2 10ZM6 10l4-7m8 7-4-7m-6.5 11 .6 3M12 14v3m4.5-3-.6 3',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 6v6l4 2',plus:'M5 12h14M12 5v14',spin:'M4 10a8 8 0 0 1 14-3l2 2m0-5v5h-5M20 14a8 8 0 0 1-14 3l-2-2m0 5v-5h5',
  edit:'M4 16 16 4q1-1 2 0l2 2q1 1 0 2L8 20l-5 1ZM14 6l4 4',glass:'M5 3h14l-1.6 17H6.6ZM6 9q3-2 6 0t6 0'
}
const icon=(key,n=18)=>`<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[key]}"/></svg>`
const art=(id,n=72,cls='dish')=>`<img class="${cls}" src="../art/${id}.webp" width="${n}" height="${n}" alt="">`
const btn=(action,txt,cls='link',attrs='')=>`<button type="button" class="${cls}" data-do="${action}" ${attrs}>${txt}</button>`
const primary=(a,t,disabled=false)=>btn(a,t,'paint',disabled?'disabled':'')
const ib=(a,i,label,n=19)=>btn(a,icon(i,n),'icon',`aria-label="${label}"`)
const over=t=>`<div class="over">${t}</div>`
const note=(t,kind='')=>`<p class="notice ${kind}" role="status">${t}</p>`
const mast=()=>`<header>${ib('menu','menu','Menu',23)}${btn('today','Déjeuner','logo')}${ib('library','book','Recipe library',23)}</header>`
const verso=(name,tools='')=>`<header class="verso">${over(name)}${tools}</header>`
const leaf=(head,content,foot='',cls='')=>`<section class="leaf ${cls}">${head}<div class="scroll">${content}</div>${foot?`<footer>${foot}</footer>`:''}</section>`
const heading=(k,title,id)=>`<div class="heading"><div>${over(k)}<h1>${title}</h1></div>${art(id,110)}</div>`
const row=(a,name,sub='')=>btn(a,`<span>${name}${sub?`<small>${sub}</small>`:''}</span>${icon('next',16)}`,'row')
const pair=(a,b,right=false)=>wide?a+b:right?b:a
const lead=(title,body,footer='',side='',top='')=>`<div class="veil ${side}"><section role="dialog" aria-modal="true" aria-label="${title}" class="sheet"><div class="sheetHead"><div>${top?over(top):''}<h2>${title}</h2></div>${ib('close','close','Close')}</div><div class="tray">${body}</div>${footer?`<footer>${footer}</footer>`:''}</section></div>`
const days=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'], slots=['Breakfast','Lunch','Dinner']
const original=[
 ['Pear & oat porridge','White bean salad','Leek & potato gratin'],
 ['Toast with honey','Garden omelette','Lemon roast chicken'],
 ['Apple bircher','Chicken on toast','Lentils with chard'],
 ['Yogurt & pears','Radish & herb salad','Trout en papillote'],
 ['Eggs on toast','Leftover trout','Rosemary white beans'],
 ['Buttermilk pancakes','Farro & roasted roots','Herb roast with jus'],
 ['Plum crumble','Tomato tart','Vegetable stew']
]
const images=[[4,3,8],[5,7,6],[4,5,8],[4,3,10],[7,10,8],[7,9,6],[4,5,8]]
const askText='Something hearty with 3 carrots and half a head of cabbage in under 30 min. No soup.'
const weekText='Lighter this week, no soup, something Mexican-ish.'
let state,wide=innerWidth>=720,active
function bars(left){
  const plan=primary('planning','Plan my week '+icon('arrow'))
  const quick=btn('ask',icon('quick',22)+'Quick recipe')
  return wide?(left?quick:plan):plan+quick
}
function arrows(inner,period){
  return `<div class="arrows">${ib(period+':-1','prev','Previous '+period,16)}${inner}${ib(period+':1','next','Next '+period,16)}</div>`
}
const tabs=on=>`<div class="tabs">${['today','week'].map((k,i)=>btn(k,i?'This Week':'Today',k===on?'current':'')).join('')}</div>`
function today(){
 const d=state.day
 const date=`<h1 class="date">${days[d]}, <i>May ${14+d}</i></h1>`
 const nav=wide?arrows(date,'day'):date+arrows(tabs('today'),'day')
 return leaf(mast(),`${art(13,390,'scene')}${nav}
 ${d===3&&state.meals[4][2]===original[4][2]?btn('ahead',icon('clock',19)+'<span><b>Tomorrow’s rosemary white beans</b><small>Start ahead: 8 h the day before</small></span>'+icon('next',15),'reminder'):''}
 ${state.meals[d].map((t,i)=>meal(d,i,t)).join('')}`,bars(true),'today')
}
function meal(d,i,t){
 const open=state.expanded===i, idx=d*3+i
 const ahead=idx===14&&t===original[4][2]
 const meta=state.status[idx]||state.times[idx]||(['10 min','15 min','25 min'][i])
 return `<article class="meal">${btn('expand:'+i,`${art(state.pics[d][i],86)}<span class="copy"><span class="pigment p${i}">${slots[i]}</span><span class="title">${t}</span><small>${ahead?'45 min':meta}</small>${state.extra[idx]?`<small>With ${state.extra[idx]}</small>`:''}${ahead?'<small class="ochre">Start ahead: 8 h the day before</small>':''}</span>${icon('down',16)}`,'mealHead',`aria-expanded="${open}"`)}
 ${open?mealBody(d,i,t):''}</article>`
}
function mealBody(d,i,t){
 const data=detailsFor(t)
 return `<div class="details"><p>${data[0]}</p><p><b>Method</b> &nbsp;${data[1]}</p>
 <div class="tools">${btn('cooked','Cooked')}${btn('skipped','Skipped')}${btn('swap','Swap')}${btn('newDish','Something new')}</div>
 <div class="tools">${btn('portion','Portion size')}${btn('people','Who’s eating')}${btn('extras','Add an extra')}</div>
 <h3>For ${state.portions} servings</h3>${ingredients(data[2])}<p><b>Per serving</b><br>390 kcal · 16 g protein · 45 g carbs · 16 g fat</p>
 ${btn('mealRecipe','Open the recipe')}</div>`
}
function week(){
 const re=btn('replan',icon('spin',16)+'Re-plan week')
 const range=state.offset===0?'May 14–20':state.offset===1?'May 21–27':'May 7–13'
 return leaf(wide?verso('This Week',re):mast(),`${art(11,390,'scene short')}
 ${wide?'':arrows(tabs('week'),'week')}
 <div class="weekTitle">${wide?arrows(`<h2>${range}</h2>`,'week'):`<h2>${range}</h2>${re}`}</div>
 ${state.meals.map((ms,d)=>`<div class="day">
 ${btn('weekday:'+d,`<span class="stamp ${d===3&&!state.offset?'now':''}">${days[d].slice(0,3)}<em>${14+d+7*state.offset}</em></span><span class="copy"><span class="title">${ms[2]}</span><small>${d===4&&ms[2]===original[4][2]?'Start ahead: 8 h the day before':ms[1]+' for lunch'}</small></span>${icon('down',16)}`,'dayHead',`aria-expanded="${state.weekday===d}"`)}
 ${state.weekday===d?`<div class="dayDetail">${ms.map((t,i)=>`<p><b>${slots[i]}</b> · ${t}</p>`).join('')}${btn('viewday:'+d,'View meals & notes')}</div>`:''}</div>`).join('')}`,bars(false),'week')
}
function home(){return pair(today(),week(),state.base==='week')}

const recipe=(title,art,min,reason,course='Main',amount='')=>({title,art,min,reason,course,amount})
const library=[
 recipe('Ginger cabbage noodles',8,25,'Uses carrot, cabbage · Buy: ginger','Main','Needs 1 head; you have ½ · make half'),
 recipe('Crisp cabbage pancakes',3,20,'Uses carrot, cabbage · Buy: eggs'),
 recipe('Carrot & lentil bowls',9,25,'Uses carrot · Buy: lentils'),
 recipe('Carrot flatbreads',5,20,'Uses carrot · Buy: yogurt'),
 recipe('Cabbage fried rice',9,20,'Uses cabbage · Buy: peas'),
 recipe('Chickpeas with carrot',8,25,'Uses carrot · Buy: chickpeas'),
 recipe('Braised cabbage wedges',3,25,'Uses cabbage · Buy: stock','Side'),
 recipe('Chicken & carrot wraps',6,15,'Uses carrot · Buy: chicken'),
 recipe('Carrot fritters',7,20,'Uses carrot · Buy: eggs','Side'),
 recipe('Warm cabbage salad',3,15,'Uses cabbage · Buy: walnuts','Side')
]
const juice=recipe('Carrot cooler',7,5,'Uses carrot · Buy: orange','Drink')
const lime=recipe('Mint limeade',7,5,'Uses mint, limes','Drink')
const writtenOptions=[recipe('Carrot & cabbage rösti',3,25,'Uses carrot, cabbage · Buy: egg'),recipe('Golden vegetable rice',9,20,'Uses carrot, cabbage · Buy: rice'),recipe('Cabbage & carrot sauté',3,20,'Uses carrot, cabbage · Buy: garlic')]
const citrus=[recipe('Lime chicken',6,25,'Uses chicken, mint, limes'),recipe('Chicken & mint bowls',9,20,'Uses chicken, mint · Buy: rice'),recipe('Minted chicken salad',3,15,'Uses chicken, limes · Buy: greens')]
const requests={
  weak:'I have carrots, leeks and fennel. What can I cook?',
  none:'A dessert with fennel and leeks.',
  empty:'A baked dessert with mint and limes.',
  allergy:'Something with shrimp, mint, limes and chicken.',
  loosened:'Something hearty with mint, limes and chicken. No soup.',
  offTopic:'What’s the weather this weekend?',
  noDrink:'Something hearty tonight, under 30 min.',
  limit:'Something hearty with carrot and cabbage.',
  reading:'A cozy supper like the one we had in Lyon.',
  failed:'Something hearty with mint, limes and chicken.'
}
function interpret(text,weekly=false){
 let list=[], foods=[]
 const has=r=>r.test(text.toLowerCase())
 for(const [test,label] of [[/carrot/,has(/3 carrots|three carrots/)?'carrot ×3':'carrot'],[/cabbage/,has(/half|½/)?'cabbage ½ head':'cabbage'],[/leek/,'leeks'],[/fennel/,'fennel'],[/shrimp/,'shrimp'],[/mint/,'mint'],[/lime/,'limes'],[/chicken/,'chicken'],[/spinach/,'spinach'],[/potato/,'potatoes'],[/tomato/,'tomatoes'],[/egg/,'eggs'],[/bean/,'beans']])if(has(test))foods.push(label)
 if(foods.length)list.push((weekly?'Use up: ':'Using: ')+foods.join(' · '))
 for(const [test,label] of [[/hearty/,'Hearty'],[/light/,'Light'],[/mexican/,'Mexican'],[/mediterranean/,'Mediterranean'],[/quick/,'Quick'],[/no soup/,'No soup'],[/no drinks/,'No drinks'],[/dessert/,'Dessert'],[/baked/,'Baked'],[/spicy/,'Spicy'],[/vegetarian/,'Vegetarian']])if(has(test))list.push(label)
 const time=text.match(/(\d+)\s*min/i)
 if(time)list.splice(list.includes('No soup')?list.indexOf('No soup'):list.length,0,'Under '+time[1]+' min')
 return list
}
const chips=(arr,group='q')=>`<div class="chips">${arr.map((txt,i)=>btn('remove:'+group+':'+i,escapeText(txt)+icon('close',14),'chip',`aria-label="Remove ${escapeText(txt)}"`)).join('')}</div>`
function field(id,label,value,placeholder){
 return `<div class="field"><label for="${id}">${label}<small id="${id}Count">${value.length} / 300</small></label><textarea id="${id}" rows="3" maxlength="300" placeholder="${placeholder}">${escapeText(value)}</textarea></div>`
}
function result(r,i,written=false){
 return `<article class="result"><div class="dishLine">${art(r.art,65)}<div><h3>${r.title}</h3><small>${r.min} min · ${r.course}</small></div></div>
 <p>${r.reason}</p>${r.amount?`<p class="ochre">${r.amount}</p>`:''}
 <div class="tools">${btn('open:'+i,'Open')}${btn('add:'+i,'Add to plan')}${written?state.saved?'<span class="saved">'+icon('check',16)+'Saved</span>':btn('save','Save to library'):''}</div></article>`
}
function quick(){
 const mode=state.mode, editing=['ask','reading','failed','offTopic'].includes(mode)
 const ask=field('ask','What would you like?',state.ask,'Try “I have 3 carrots and half a cabbage. Something hearty in under 30 min, no soup.”')
 let form=`${ask}${mode==='failed'?note('We couldn’t read your request. Please try again.','bad'):mode==='offTopic'?note('Quick recipe answers food questions. Try “What can I cook with carrots?”'):''}
 <div class="find">${mode==='reading'?'<p role="status" class="loading">Reading your ask…</p>':primary('find',mode==='failed'?'Try again':'Find'+icon('arrow'),!state.ask.trim())}</div>`
 let title='Quick recipe', body=''
 const summary=editing?'':chips(state.q)
 if(editing){
  body=wide?`<div class="columns"><div class="still">${art(3,155)}<h2>Quick recipe</h2></div><div>${form}</div></div>`:form
 }else{
  const isWritten=mode==='written', empty=mode==='empty'||mode==='none', weak=mode==='weak'
  const drink=state.drink
  const notice={
   allergy:note('Shrimp is on Sam’s allergy list, so nothing here uses it.','bad'),
   loosened:note('No hearty dishes matched. These lighter options still leave out soup.'),
   limit:note('Daily AI limit reached. You can still search your library. More requests in 6 h.'),
   weak:note('The closest match uses just one of your three ingredients.')
  }[mode]||''
  const items=isWritten?result(state.ai,'ai',true):empty?
    `<div class="nothing">${art(2,91)}<h3>Nothing found</h3><p>No dish in your library matches this request.</p></div>`:
    state.matches.slice(0,state.count).map((r,i)=>result(r,i)).join('')
  const drinkLine=!drink?'':btn('open:drink',icon('glass',16)+`<span>To drink: <b>${drink.title}</b> · ${drink===lime?'uses mint, limes':'uses carrot'}</span>`+icon('next',14),'drink')
  const more=!empty&&!isWritten&&state.matches.length>state.count?btn('more','Show more'):''
  const write=mode==='limit'?'':weak||empty?`<div class="write">${primary('write','Write one for me')}<small>Uses 1 AI request · 4 left today</small></div>`:btn('write',isWritten?'Write another':'Write one for me')
  const author=write&&!weak&&!empty?`<div class="author">${write}${wide?'':'<small class="aiCost">1 AI request</small>'}</div>`:write
  const foot=`<div class="resultFoot">${more}${author}</div>`
  const tag=isWritten?'Written for you · AI':state.count>3?'10 library matches':'From your library'
  const right=`${notice}${empty?'':over(tag)}${items}${state.count===10&&!isWritten?'<small class="listEnd">10 of 10 recipes</small>':''}${drinkLine}${foot}`
  body=wide?`<div class="columns"><div class="request">${form}${summary}${mode==='limit'||weak||empty?'':'<small>Writing a dish uses 1 AI request.</small>'}</div><div class="matches">${right}</div></div>`:`${summary}<div class="matches">${right}</div>`
 }
 return `<div class="veil"><section role="dialog" aria-modal="true" aria-label="Quick recipe" class="sheet quick ${editing?'entry':''}">
 <div class="sheetHead">${wide&&editing?'':`<h2>${title}</h2>`}${!wide&&!editing?btn('edit','Edit request'):''}${ib('close','close','Close')}</div>
 <div class="tray">${body}</div></section></div>`
}
function detailsFor(t){
 if(/limeade/.test(t))return ['A cool, tart drink with garden mint.','Muddle mint with lime juice and sugar. Stir in cold water and pour over ice.',['Mint|8 leaves','Limes|2','Sugar|1 tbsp','Cold water|400 ml']]
 if(/cooler/.test(t))return ['Bright carrot juice with a squeeze of orange.','Juice the carrots and orange. Stir together and serve over ice.',['Carrots|2','Orange|1']]
 if(/Trout/.test(t))return ['Tender trout baked in parchment with herbs and lemon.','Lay the fillets on parchment with lemon, herbs and olive oil. Fold into parcels and bake until the fish flakes easily.',['Trout|2 fillets','Lemon|1','Fresh dill|4 sprigs','Olive oil|1 tbsp']]
 if(/rösti|pancakes|fritters/.test(t))return ['A crisp, golden skillet cake with tender vegetables inside.','Salt and squeeze the shredded vegetables. Mix with the egg and flour, then pan-fry small cakes until set and golden on both sides.',['Carrots|3','Cabbage|½ head','Egg|1','Flour|2 tbsp']]
 if(/noodles/.test(t))return ['Springy noodles tossed with sweet carrots, wilted cabbage and fresh ginger.','Boil the noodles and drain. Stir-fry the vegetables with grated ginger, then toss with noodles and soy sauce.',['Cabbage|1 head','Carrots|3','Ginger|2 cm','Wheat noodles|180 g','Soy sauce|1 tbsp']]
 if(/beans/.test(t))return ['Creamy white beans with rosemary and lemon.','Soak the beans overnight. Drain, cover with fresh water and cook with rosemary until tender. Finish with lemon.',['Dry white beans|160 g','Rosemary|2 sprigs','Lemon|1']]
 if(/Radish/.test(t))return ['A crisp, lemony salad with white beans and parsley.','Slice the radishes thinly and toss with the beans, parsley and lemon dressing just before serving.',['Radishes|160 g','White beans|260 g','Parsley|20 g','Lemon dressing|60 ml']]
 return ['A recipe from the kitchen notebook.','Follow the full recipe for cooking instructions.',[]]
}
const ingredients=lines=>lines.map(line=>`<div class="row">${line.split('|')[0]}<small>${line.split('|')[1]}</small></div>`).join('')
function recipePage(){
 const r=state.selected,[intro,method,lines]=detailsFor(r.title)
 return lead(r.title,`<div class="recipe">${art(r.art,126)}<div>${over(r.course)}<p>${r.min} min · 2 servings</p></div></div>
 <p>${intro}</p><p class="method"><b>Method</b> &nbsp;${method}</p>${lines.length?'<h3>For 2 servings</h3>'+ingredients(lines):''}`,
 btn('back','Back')+(r===state.ai&&!state.saved?btn('save','Save to library'):'')+primary('add:selected','Add to plan'),'center',r===state.ai?'Written for you · AI':'Recipe library')
}
function picker(){
 const r=state.selected,extra=r.course!=='Main'
 const options=state.meals.map((day,i)=>btn('pickDay:'+i,days[i].slice(0,3)+`<em>${14+i}</em>`,'pick',`aria-pressed="${state.pickDay===i}" ${i<3?'disabled':''}`)).join('')
 return lead('Add to plan',`<div class="dishLine">${art(r.art,78)}<div><h3>${r.title}</h3><small>${r.min} min · ${r.course}</small></div></div>
 <h3>May 14–20</h3><div class="picks">${options}</div><h3>Meal</h3>${slots.map((s,i)=>btn('pickSlot:'+i,`<span>${s}<small>${state.meals[state.pickDay][i]}</small></span><span class="radio"></span>`,'row',`aria-pressed="${i===state.pickSlot}" ${state.pickDay===3&&i===0?'disabled':''}`)).join('')}
 ${note(extra?'Adds an extra to '+days[state.pickDay]+'’s '+slots[state.pickSlot].toLowerCase()+'. The meal stays as planned.':'Replaces '+state.meals[state.pickDay][state.pickSlot]+' for '+days[state.pickDay]+'’s '+slots[state.pickSlot].toLowerCase()+'.','good')}`,btn('back','Cancel')+primary('confirm',extra?'Add extra':'Replace meal'),'center')
}
const swapChoices=[recipe('Warm farro salad',9,20,'Uses roasted roots'),recipe('Lentil & radish bowl',3,15,'Uses your lentils'),recipe('Chard on toast',5,15,'Packs well')]
function swap(){
 return lead('Swap',`<p>Tap a recipe to replace this meal.</p><h3>Picked for this week</h3>${swapChoices.map((r,i)=>`${i===1?'<h3>More from your library</h3>':''}${btn('choose:'+i,art(r.art,70)+`<span class="copy"><span class="title">${r.title}</span><small>${r.min} min · ${r.reason}</small></span>`+icon('next',16),'row swap')}`).join('')}
 <h3>Excluded</h3><div class="row"><span>Shrimp noodles<small>Shellfish · Sam’s allergy</small></span></div><div class="row"><span>Grilled eggplant<small>Needs a grill · not in your kitchen</small></span></div>`,'','',days[state.day]+' '+slots[state.expanded])
}
function weekly(){
 return `${field('weekly','Anything special this week?',state.weekText,'Try “Lighter this week, no soup.”')}<div id="weekChips">${chips(state.w,'w')}</div>`
}
function replan(){
 return lead('Keep any of these?',`<p>Check the meals you want to keep. We’ll replace the rest. Cooked, eaten and skipped meals stay put.</p>
 <div class="weekly">${weekly()}</div>
 ${state.meals.map((day,d)=>d<3?'':`<h3>${days[d]}, May ${d+14}</h3>${day.map((t,i)=>{
  const k=d*3+i
  return state.status[k]?'':`<label class="row keep"><input type="checkbox" value="${k}" ${state.keep.has(k)?'checked':''}><span><small>${slots[i]}</small>${t}</span></label>`
 }).join('')}`).join('')}`,`<span id="count" role="status">${state.keep.size} to keep</span>`+primary('redo','Re-plan'),'right','Re-plan week · May 14–20')
}
function planning(){
 const left=leaf(mast(),`${heading('Plan my week','Anything new?',3)}
 <p>Add groceries you’ve bought since last time.</p>
 <div class="tools">${btn('food','Type a list')+btn('food','Photo')+btn('food','By hand')}</div>
 <div class="weekly">${weekly()}</div>
 ${row('preps','This week’s preps','Choose your batch preps')+row('breakfasts','My breakfasts')}
 ${arrows('<strong>May 21–27</strong>','planWeek')}`,btn('today','Cancel')+primary('make','Make the plan'))
 const right=leaf(verso('Review meals'),`<div class="facing">${art(12,390,'scene')}<h2>May 21–27</h2><p>Your meals will appear here when you make the plan.</p></div>`)
 return pair(left,right)
}
const paces=['Quick','Normal','Home','Project']
function settings(diet){
 const settingsIndex=leaf(mast(),heading('Household','Settings',1)+row('days','Cooking days','How much time you have each day')+row('diet','Sam','Diet and preferences')+row('pantry','Pantry')+row('today','Today'))
 const head=wide?verso(diet?'Sam':'Settings'):mast()
 const content=diet?`${heading('Sam · Preferences','Food & diet',3)}
 <h3>Allergies</h3><p>These foods are always excluded.</p><div class="row">Shellfish<small class="bad">Always avoid</small></div>
 <h3>Soft diet</h3><p>We’ll favor meals that fit when we can.</p>
 <textarea aria-label="Soft diet" id="diet" rows="2">${escapeText(state.diet)}</textarea>
 <small id="understood" class="understood">${dietLine(state.diet)}</small>
 <h3>Favorite cuisines</h3><div class="row">Italian, Greek</div>`:
 `${heading('Settings','Cooking days',7)}<p>Each day’s pace is a preference.</p>
 <div class="pace">${days.map((d,i)=>`<div><strong>${d.slice(0,3)}</strong><div class="segment" role="group" aria-label="${d}">${paces.map((p,j)=>btn('pace:'+i+':'+j,p,'',`aria-pressed="${state.paces[i]===j}"`)).join('')}</div></div>`).join('')}</div>
 <div class="key">${['About 30 minutes in all.','About an hour in all.','Up to 30 min hands-on, any total time.','Time for a more involved recipe.'].map((t,i)=>`<div><b>${paces[i]}</b><span>${t}</span></div>`).join('')}</div>`
 return pair(settingsIndex,leaf(head,content,btn('today','Cancel')+primary('saveSettings','Save')),true)
}
function dietLine(text){
 const choices=[[/low.?carb|lchf/i,'Low carb'],[/med diet|mediterranean/i,'Mediterranean'],[/keto/i,'Keto'],[/veggie|vegetarian/i,'Mostly vegetarian'],[/vegan/i,'Mostly vegan']].filter(([pattern])=>pattern.test(text)).map(x=>x[1])
 return choices.length?'Understood as: '+choices.join(' · '):''
}
const basics=['Salt','Black pepper','Garlic powder','Onion powder','Paprika','Cumin','Oregano','Cinnamon','Chili flakes','Olive oil','Vegetable oil','Vinegar','Soy sauce','Mustard','Honey']
const labels=['In','Low','Out','Not listed']
function basicSheet(){
 return lead('Which basics do you already have?',`<p>Pick what you have at home. We’ll leave it off your shopping list.</p>
 ${['Spices & seasonings','Oils & condiments'].map((name,g)=>`<h3 class="${g?'blue':'ochre'}">${name}</h3><div class="options">${basics.map((b,i)=>(i>=9)===!!g?btn('basic:'+i,icon('check',15)+b,'option',`aria-pressed="${state.picked.has(i)}"`):'').join('')}</div>`).join('')}
 <small class="hint">You can change these later in Pantry.</small>`,btn('skip','Skip')+primary('saveBasics','Add to pantry',!state.picked.size),'','Plan my week')
}
function pantry(){
 const left=leaf(mast(),`${art('pantry-full',390,'scene cupboard')}
 <div class="tools shelf">${btn('stock','Basics')+btn('staples','Staples')+btn('dates','Use by')+btn('editItem','Edit item')}</div>
 <h3>Ready to use</h3>${ingredients(['Roasted roots|350 g'])}
 <h3 class="blue">Batch preps</h3>${ingredients(['Lemon dressing|120 ml'])}
 <h3 class="ochre">On the shelf</h3>${ingredients(['Carrots|3','Cabbage|½ head','Farro|250 g'])}
 <div id="basics"><div class="stockHead"><h2>Basics</h2>${art(1,82)}</div>
 <p>Tap to add an item or change its stock.</p>
 <small>In → Low → Out → In</small></div>
 ${basics.map((b,i)=>{
   let level=state.stock[i], measured=i===11
   return btn('level:'+i,`<span>${b}</span><span class="level l${level}">${measured?state.amount+' ml '+icon('edit',15):`<i>${level===3?icon('plus',16):''}</i>${labels[level]}`}</span>`,'row stockRow',`aria-label="${b}, ${measured?'edit amount':labels[level]+', tap for '+labels[(level+1)%3*(level===3?0:1)]}"`)
 }).join('')}`,primary('food',icon('plus')+'Add food')+(wide?'':btn('shopping',icon('basket')+'Shopping List')))
 const shopping=[['Produce',['Fresh ginger','Lemons','Parsley']],['Fish & meat',['Trout fillets','Chicken thighs']],['Dry goods',['Wheat noodles','Lentils','Rice']]]
 const right=leaf(wide?verso('Shopping List',btn('week','This Week')):mast(),`${wide?'':'<h2>Shopping List</h2>'}${art('shopping-basket',300,'scene basket')}
 <p class="progress">${state.bought.size} of 8 checked</p>${shopping.map(([name,items],g)=>`<h3 class="${['','blue','ochre'][g]}">${name}</h3>${items.map((it,i)=>`<label class="row buy"><input type="checkbox" value="${g*3+i}" ${state.bought.has(g*3+i)?'checked':''}><span>${it}</span></label>`).join('')}`).join('')}`,wide?'':btn('pantry','Back to Pantry'))
 return pair(left,right,state.base==='shopping')
}
function menuSheet(){
 return lead('Déjeuner',[['today','Today'],['week','This Week'],['planning','Plan my week'],['pantry','Pantry'],['shopping','Shopping List'],['library','Recipe library'],['preps','Prep'],['foods','Foods'],['notes','Notes'],['days','Settings'],['diet','Profile']].map(args=>row(...args)).join(''))
}
function draw(keepScroll=false){
 const oldFocus=document.activeElement?.dataset.do
 const old=Array.from(document.querySelectorAll('.scroll,.tray,.matches'),el=>el.scrollTop)
 const content=state.base==='planning'?planning():['pantry','shopping'].includes(state.base)?pantry():['days','diet'].includes(state.base)?settings(state.base==='diet'):home()
 const overlay={quick,recipe:recipePage,picker,swap,replan,basics:basicSheet,menu:menuSheet,amount:()=>lead('Vinegar',`<label>Amount in ml<input type="number" min="0" id="amount" value="${state.amount}"></label>`,btn('close','Cancel')+primary('amountSave','Save'))}
 $('#book').className=wide?'spread':'single'
 $('#book').innerHTML=content+(overlay[state.overlay]?.()||'')+(state.flash?`<div class="toast" role="status">${state.flash}</div>`:'')
 document.querySelectorAll('.leaf').forEach(el=>el.inert=!!state.overlay)
 if(keepScroll)document.querySelectorAll('.scroll,.tray,.matches').forEach((el,i)=>el.scrollTop=old[i]||0)
 else{
  const expanded=$('.mealHead[aria-expanded=true]')
  if(expanded)scrollToElement(expanded,'.scroll')
  if(state.stockView&&$('#basics'))scrollToElement(state.overlay==='amount'?$('[data-do="level:7"]'):$('#basics'),'.scroll')
  if(state.count===10&&$('.matches')){
   const el=wide?$('.matches'):$('.tray')
   el.scrollTop=el.scrollHeight
  }
 }
 if(keepScroll&&oldFocus)document.querySelector('[data-do="'+oldFocus+'"]')?.focus({preventScroll:true})
 $('#one').setAttribute('aria-pressed',!wide)
 $('#two').setAttribute('aria-pressed',wide)
}
function scrollToElement(el,root){
 const parent=el.closest(root)
 parent.scrollTop+=el.getBoundingClientRect().top-parent.getBoundingClientRect().top
}
function readExample(mode){
 state.mode=mode
 state.q=interpret(state.ask)
 state.matches=/half|½/.test(state.ask)?library:library.map(r=>({...r,amount:''}))
 state.drink=juice
 state.count=3
 state.saved=false
 state.ai=writtenOptions[0]
 if(['allergy','loosened','failed','empty'].includes(mode)){state.drink=lime;state.matches=citrus}
 if(['noDrink','none','weak'].includes(mode))state.drink=null
 if(mode==='noDrink')state.matches=library.slice(0,3).map((r,i)=>({...r,reason:['Uses your cabbage · Buy: ginger','Uses your carrots · Buy: eggs','Uses your carrots · Buy: lentils'][i],amount:''}))
 if(mode==='weak')state.matches=[library[2]]
 if(mode==='more')state.count=10
}
function reset(id){
 if(!keys.includes(id))id='ask'
 active=id
 $('#screen').value=id
 $('#caption').textContent=catalog[id][1]
 state={base:'today',overlay:'',day:3,offset:0,expanded:null,weekday:null,meals:structuredClone(original),pics:structuredClone(images),status:{9:'Eaten'},times:{},extra:{},limited:id==='limit',portions:2,
 ask:requests[id]??(id in examples['Quick recipe']&&id!=='ask'?askText:''),weekText, w:interpret(weekText,true),keep:new Set(),picked:new Set(),bought:new Set(),stock:[0,1,2,3,0,3,1,0,3,0,3,0,2,1,3],amount:100,
 paces:[0,0,2,0,0,1,3],diet:'Low-carb, mostly Mediterranean',pickDay:4,pickSlot:2,flash:'',stack:[]}
 if(id in examples['Quick recipe']){
  state.overlay='quick'
  readExample(['open','add','drink','extra'].includes(id)?'results':id==='saved'?'written':id)
  if(id==='saved')state.saved=true
  if(['open','add','drink','extra'].includes(id)){
   state.selected=['drink','extra'].includes(id)?juice:library[0]
   state.overlay=['add','extra'].includes(id)?'picker':'recipe'
   state.stack=['quick']
  }
 }else if(['week','replan','keep'].includes(id)){
   state.base='week'
   if(id!=='week')state.overlay='replan'
   if(id==='keep')state.keep=new Set([10,11])
 }else if(id==='ahead')state.day=4
 else if(['meal','swap'].includes(id)){state.expanded=1;if(id==='swap')state.overlay='swap'}
 else if(['days','diet','planning','pantry','shopping'].includes(id))state.base=id
 else if(id==='stock'||id==='measured'){state.base='pantry';state.stockView=true;if(id==='measured')state.overlay='amount'}
 else if(['basics','picked'].includes(id)){state.base='planning';state.overlay='basics';if(id==='picked')state.picked=new Set([0,1,4,8,9,14])}
 else if(id==='menu')state.overlay='menu'
 draw()
}
function selectExample(id){
 history.replaceState(null,'','#'+id)
 reset(id)
}
$('#screen').onchange=e=>selectExample(e.target.value)
$('#prev').onclick=()=>selectExample(keys[(keys.indexOf(active)+keys.length-1)%keys.length])
$('#next').onclick=()=>selectExample(keys[(keys.indexOf(active)+1)%keys.length])
$('#reset').onclick=()=>reset(active)
$('#one').onclick=()=>{wide=false;draw()}
$('#two').onclick=()=>{wide=true;draw()}
onhashchange=()=>reset(location.hash.slice(1))
reset(location.hash.slice(1))

// All mutations below affect the current sample only.
let timer
function flash(msg){
 clearTimeout(timer)
 state.flash=escapeText(msg)
 timer=setTimeout(()=>{state.flash='';$('.toast')?.remove()},2600)
}
function dismiss(){
 state.overlay=''
 state.stack=[]
 state.keep.clear()
 draw()
}
function push(view){
 state.stack.push(state.overlay)
 state.overlay=view
 draw()
}
function view(base){
 state.base=base
 state.overlay=''
 state.stack=[]
 state.stockView=false
 state.expanded=null
 state.weekday=null
 draw()
}
function find(){
 const t=state.ask
 if(!t.trim())return
 const next=/weather|stock market|politics/i.test(t)?'offTopic':/shrimp/i.test(t)?'allergy':/dessert/i.test(t)?(/mint|lime/i.test(t)?'empty':'none'):/mint|lime/i.test(t)?(/hearty/i.test(t)?'loosened':'citrus'):/fennel/i.test(t)?'weak':!/carrot|cabbage/i.test(t)?'noDrink':'results'
 const previous=state
 state.mode='reading'
 draw()
 setTimeout(()=>{
  if(state!==previous||state.mode!=='reading'||state.overlay!=='quick')return
  readExample(next)
  if(state.limited&&next!=='offTopic')state.mode='limit'
  if(next==='citrus'){state.matches=citrus;state.drink=lime}
  if(/no drinks/i.test(t)||!(/carrot|lime|mint/i.test(t)))state.drink=null
  draw()
 },480)
}
function removeChip(group,index){
 const ar=state[group],removed=ar.splice(index,1)[0]
 if(group==='q'){
  if(removed.startsWith('Using:')){
    state.drink=null
    state.matches=library.slice(0,3).map((r,i)=>({...r,reason:['Hearty · Buy: ginger','Hearty · Buy: eggs','Hearty · Buy: lentils'][i],amount:''}))
    if(!state.limited&&state.mode!=='allergy')state.mode='results'
  }else if(state.mode==='loosened'&&removed==='Hearty'){
    state.mode='results'
  }else if(state.matches.length>=3){
    state.matches=[...state.matches]
    if(removed==='No soup')state.matches.splice(2,0,recipe('Carrot & ginger soup',8,20,'Uses carrot · Buy: ginger','Soup'))
    else if(removed.includes('min'))state.matches.splice(2,0,recipe('Carrot & cabbage braise',9,45,'Uses carrot, cabbage · Buy: stock'))
    else state.matches.splice(2,0,recipe('Cabbage & carrot slaw',9,15,'Uses carrot, cabbage · Buy: lime','Side'))
    state.matches.length=Math.min(state.matches.length,10)
  }
  state.count=3
 }
 draw(true)
}
function writeDish(){
 const prior=state.ai
 if(['empty','none','weak'].includes(state.mode)){
  state.ai=state.mode==='empty'?recipe('Mint & lime pudding',4,35,'Uses mint, limes · Buy: cream','Dessert'):state.mode==='weak'?recipe('Carrot & fennel skillet',8,25,'Uses carrot, leeks, fennel'):recipe('Caramelized fennel tart',5,40,'Uses fennel, leeks · Buy: pastry','Dessert')
 }else if(state.drink===lime){
  state.ai=recipe(prior.title==='Mint & lime chicken'?'Herbed chicken rice':'Mint & lime chicken',6,20,'Uses mint, limes, chicken')
 }else state.ai=writtenOptions[state.mode==='written'?(writtenOptions.indexOf(prior)+1)%writtenOptions.length:0]
 state.mode='written'
 state.saved=false
 state.count=3
 draw()
}
function confirmMeal(){
 const d=state.pickDay,i=state.pickSlot,r=state.selected
 if(r.course==='Main'){
  state.meals[d][i]=r.title
  state.pics[d][i]=r.art
  state.times[d*3+i]=r.min+' min'
 }else state.extra[d*3+i]=r.title
 state.day=d
 flash('Added to '+days[d]+'’s '+slots[i].toLowerCase())
 view('today')
}
function spinWeek(){
 let n=0
 const alternates=[
  ['Pear toast','Egg & herb salad','Lemon chicken'],
  ['Bircher oats','Lentil bowl','Trout with greens'],
  ['Eggs with chard','Warm farro salad','Mushroom rice'],
  ['Yogurt & pears','Warm farro salad','Lemon roast chicken'],
  ['Honey toast','Grilled vegetables','Lentils with chard'],
  ['Apple porridge','Chard on toast','Trout en papillote'],
  ['Yogurt & plums','Minted peas','Braised chicken']
 ]
 for(let d=3;d<7;d++)for(let i=0;i<3;i++){
  const idx=d*3+i
  if(state.status[idx]||state.keep.has(idx))continue
  state.meals[d][i]=state.meals[d][i]===alternates[d][i]?original[d][i]:alternates[d][i]
  n++
 }
 state.keep.clear()
 flash('Week updated · '+n+' meals changed')
 view('week')
}
function toggle(set,n){if(set.has(n))set.delete(n);else set.add(n)}
$('#book').addEventListener('input',e=>{
 const {id,value}=e.target
 if(id==='ask'||id==='weekly'){
  $('#'+id+'Count').textContent=value.length+' / 300'
  if(id==='ask'){
   state.ask=value
   const findBtn=$('[data-do="find"]')
   if(findBtn)findBtn.disabled=!value.trim()
  }else{
   state.weekText=value
   state.w=interpret(value,true)
   $('#weekChips').innerHTML=chips(state.w,'w')
  }
 }else if(id==='diet'){
  state.diet=value
  $('#understood').textContent=dietLine(value)
 }
})
$('#book').addEventListener('change',e=>{
 if(e.target.closest('.keep')){
  toggle(state.keep,+e.target.value)
  $('#count').textContent=state.keep.size+' to keep'
 }else if(e.target.closest('.buy')){
  toggle(state.bought,+e.target.value)
  $('.progress').textContent=state.bought.size+' of 8 checked'
 }
})
$('#book').addEventListener('click',e=>{
 if(e.target.matches('.veil'))return dismiss()
 const b=e.target.closest('[data-do]')
 if(!b||b.disabled)return
 const [action,key,other]=b.dataset.do.split(':'),n=Number(key)
 switch(action){
  case 'today':case 'week':case 'planning':case 'pantry':case 'shopping':case 'days':case 'diet':
   if(action==='today')state.day=3
   if(action==='week'&&key)state.offset=Math.max(-1,Math.min(1,state.offset+n))
   view(action);break
  case 'menu':case 'swap':case 'replan':state.overlay=action;draw();break
  case 'close':case 'skip':dismiss();break
  case 'back':state.overlay=state.stack.pop()||'';draw();break
  case 'ask':state.overlay='quick';state.mode='ask';draw();$('#ask').focus();break
  case 'edit':state.mode='ask';draw();$('#ask').focus();break
  case 'find':find();break
  case 'remove':removeChip(key,+other);break
  case 'more':{
   state.count=Math.min(10,state.matches.length)
   draw(true)
   const fourth=document.querySelectorAll('.result')[3]
   if(fourth)scrollToElement(fourth,wide?'.matches':'.tray')
   break
  }
  case 'write':writeDish();break
  case 'save':state.saved=true;flash('Saved to your recipe library');draw(true);break
  case 'open':case 'add':
   if(key!=='selected')state.selected=key==='ai'?state.ai:key==='drink'?state.drink:state.matches[n]
   push(action==='open'?'recipe':'picker');break
  case 'pickDay':state.pickDay=n;if(n===3&&!state.pickSlot)state.pickSlot=1;draw(true);break
  case 'pickSlot':state.pickSlot=n;draw(true);break
  case 'confirm':confirmMeal();break
  case 'day':state.day=(state.day+n+7)%7;state.expanded=null;draw();break
  case 'weekday':state.weekday=state.weekday===n?null:n;draw(true);if(state.weekday!==null)$('.dayDetail').scrollIntoView({block:'nearest'});break
  case 'ahead':case 'viewday':state.day=action==='ahead'?4:n;view('today');break
  case 'expand':state.expanded=state.expanded===n?null:n;draw();break
  case 'mealRecipe':{
   const d=state.day,i=state.expanded
   state.selected=recipe(state.meals[d][i],state.pics[d][i],[10,15,25][i],'')
   push('recipe');break
  }
  case 'cooked':case 'skipped':
   state.status[state.day*3+state.expanded]=action==='cooked'?'Cooked':'Skipped'
   state.expanded=null;draw();break
  case 'choose':{
   const r=swapChoices[n],d=state.day,i=state.expanded
   state.meals[d][i]=r.title;state.pics[d][i]=r.art;state.times[d*3+i]=r.min+' min'
   state.expanded=null;flash('Swapped for '+r.title);dismiss();break
  }
  case 'redo':spinWeek();break
  case 'make':state.offset=1;flash('Your week is ready');view('week');break
  case 'pace':state.paces[n]=+other;draw(true);break
  case 'saveSettings':flash('Saved your preferences');draw(true);break
  case 'basic':toggle(state.picked,n);draw(true);break
  case 'saveBasics':state.picked.forEach(i=>state.stock[i]=0);flash('Added '+state.picked.size+' basics to your pantry');dismiss();break
  case 'stock':state.stockView=true;draw();break
  case 'level':if(n===11){state.overlay='amount';draw(true)}else{state.stock[n]=state.stock[n]===3?0:(state.stock[n]+1)%3;draw(true)}break
  case 'amountSave':state.amount=Math.max(0,+$('#amount').value);state.overlay='';draw(true);break
  case 'portion':state.portions=state.portions===2?4:2;draw(true);break
  default:flash('Outside this preview · '+(b.textContent.trim()||b.getAttribute('aria-label')));draw(true)
 }
})
document.addEventListener('keydown',e=>{
 if(!state.overlay)return
 if(e.key==='Escape')dismiss()
 if(e.key==='Tab'){
  const els=[...document.querySelectorAll('.sheet :is(button,input,textarea):not(:disabled)')]
  const first=els[0],last=els.at(-1)
  if(!$('.sheet').contains(document.activeElement)||document.activeElement===(e.shiftKey?first:last)){
   e.preventDefault()
   ;(e.shiftKey?last:first)?.focus()
  }
 }
})
