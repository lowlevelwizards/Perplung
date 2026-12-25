// GitHub Pages serves plain modules (no bundler). Keep the cache-busting
// import map exhaustive so no release can mix a fresh caller with stale code.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root=new URL("../",import.meta.url),page=new URL("index.html",root);
const paths=readdirSync(fileURLToPath(new URL("src/",root)),{recursive:true})
  .filter(path=>path.endsWith(".js")).map(path=>"./src/"+path.replaceAll("\\","/")).sort();
const old=readFileSync(page,"utf8");
const block=/\/\/ BEGIN GENERATED MODULE MAP\n[\s\S]*?\/\/ END GENERATED MODULE MAP/;
if(!block.test(old))throw Error("Missing module map markers");
const next=old.replace(block,()=>[
  "// BEGIN GENERATED MODULE MAP",
  ...paths.map(path=>"      "+JSON.stringify(path)+","),
  "      // END GENERATED MODULE MAP"
].join("\n"));
if(old!==next){
  if(process.argv.includes("--check")){
    console.error("Module map is out of date. Run npm run sync:modules.");
    process.exitCode=1;
  }else writeFileSync(page,next);
}
