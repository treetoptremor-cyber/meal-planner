// The script inside the save button. It runs on the recipe page, in the user's own browser, so
// it is self-contained (a recipe site's security policy would block loading more) and small.
// It reads the page's schema.org Recipe data, or the selected text if there is none, and opens
// the app's /save page with that in the address's # fragment, which no server ever sees.
// Shared with the browser, so this file must not import anything server-only.

/** How the script hands over the address: by opening it, or by returning it to a Shortcut. */
export type ScriptEnding = "open" | "completion";

export function saveScript(origin: string, key: string, ending: ScriptEnding = "open"): string {
  const page = JSON.stringify(`${origin}/save`);
  return [
    "(()=>{var D=document,r,s,p,",
    // Finds the first Recipe, wherever it is: top level, in an array or inside @graph.
    'f=(x,n)=>{if(r||!x||typeof x!="object"||n>6)return;',
    'if([].concat(x["@type"]).some(t=>/(^|[/:])Recipe$/.test(t))){r=x;return}',
    "Object.values(x).forEach(y=>f(y,n+1))};",
    `D.querySelectorAll('script[type*="ld+json"]').forEach(e=>{try{f(JSON.parse(e.textContent),0)}catch(_){}});`,
    'var t=v=>typeof v=="string"||typeof v=="number"?(""+v).slice(0,400):"",',
    "a=v=>[].concat(v==null?[]:v).map(t).filter(Boolean),",
    // Short labels only, so directions planted in one aren't taken. "30 Minutes or Less" is a label.
    'g=v=>a(v).join(",").split(",").map(x=>x.trim()).filter(x=>x&&x.length<60&&!/\\b(preheat|until|then|degrees)\\b|[.!?] |^\\W*(add|bake|boil|cook|heat|mix|place|pour|roast|serve|simmer|stir|whisk)\\b.*(\\d|\\bthe\\b)/i.test(x)).slice(0,60),',
    `c=D.querySelector('link[rel="canonical"]'),`,
    "u=c&&/^https?:/.test(c.href)?c.href:location.href,",
    "d={url:u,title:D.title.slice(0,300)};",
    "if(r){p=[].concat(r.author||[])[0];",
    "d={url:u,title:t(r.name)||d.title,",
    "ingredients:a(r.recipeIngredient||r.ingredients).filter(x=>x.length<300&&!/^\\W*(step\\b|preheat)/i.test(x)).slice(0,100),",
    "yield:a(r.recipeYield)[0],prep_time:t(r.prepTime),cook_time:t(r.cookTime),total_time:t(r.totalTime),",
    "category:g(r.recipeCategory),cuisine:g(r.recipeCuisine),keywords:g(r.keywords),author:t(p&&p.name||p)}}",
    'if(!(d.ingredients||[]).length){s=(""+getSelection()).trim();if(s)d.text=s.slice(0,6000)}',
    `s=${page}+"\\x23"+encodeURIComponent(JSON.stringify({k:${JSON.stringify(key)},d:d}));`,
    ending === "open" ? 'open(s,"_blank")' : "completion(s)",
    "})()",
  ].join("");
}

/** The script as a bookmark's address. Only what a bookmark field would misread is escaped. */
export const bookmarklet = (origin: string, key: string): string =>
  `javascript:${saveScript(origin, key).replace(/[%#"<>\s]/g, (character) => encodeURIComponent(character))}`;
