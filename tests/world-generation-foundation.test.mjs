import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {generateLayout} from "../src/game/layout.js";
import {dungeonLayout} from "../src/game/dungeon-layout.js";
import {createWorld,persistentCheckpoint,restoreWorld,layoutForWorld} from "../src/game/world.js";
import {worldDefinition,definitionForLayout,checkpointLayoutVersion,parseWorldSeed,seedFromUrl,previewWorldUrl} from "../src/game/world-definition.js";
import {referenceGeography} from "../src/environment/world-geography.js";
import {createTerrainField,referenceTerrain,terrainForGeography} from "../src/environment/terrain.js";

const hash=o=>createHash("sha256").update(JSON.stringify(o)).digest("hex");
// Captured from deployed 336806ea prior to W0, no visual or gameplay changes.
const reference={
  "terrain":"8ad8802760795ce00b74ee218f1c5cb025739c6d763065c06891ded0c44bc9cf",
  "seeds":{
    "0":[
      "9873cf811b8c9984569ad6ec827daead9aaefc2362dedf98524ac05eeaba58ee",
      "ba75889f17892a9818535ac99efe8802a90e61b38771805c831f010a4fc94756",
      "6dc55cce5ba436784be3fd18c79e45747a279ba6eda71a26a6b401ea978d4073",
      "b552e2cc3626b8a66ba17e3944e45665ed142247b35cc6b6d0b03a3a1c4e30d3"
    ],
    "1":[
      "27eb34faf1ab48aa2b7888d0b505e93870cd3522a34b51a33ddc906023fbb899",
      "25a851b0719f89d16bf34593d9309e8275b152c327196c7d05d051c7c7cae108",
      "08e8058819ea856698b0bc1ba4972cc3a9ac2a491e4bdf6aa33b575067b3f7ac",
      "f4cb561fe301744cf305b8b73538181e97bc8a911776b67f2059af385b92ae54"
    ],
    "42":[
      "79ed3bba4d74f223f49c0273bf18511bc0c4386ea084dc8f1d9bd0ae52ff5f95",
      "d85bcbfa414cafb8a1c974e715f53025baab95ed86f696b1fc27a14e7d21e9a0",
      "7e4d2b9483e058f395af17e821cc2c96771ab12dd3dcc9538eeeccab633f3108",
      "6b371fbe32dae246c581e651f20bb4f925a8945244228bc609fd7fa82b339480"
    ],
    "123":[
      "122da9d3cd70c1146f41eaa33101aa20280bd463b78ff00e90dd3d9464ecd5b3",
      "d2c721eff27833b8c48fbcaf241a46b9a648f6d26e7cf36892ddea0ebf337767",
      "f5662348baa5770f0d008afec390e50446a2d45cdae113a966d37318968eea17",
      "0c86d6b92da5392e82dd5a48bd118edc51acc3f47e5f388cff4e8cf8a03c08c0"
    ]
  }
};

test("reference terrain, water meshes, mask pixels and trails are identical",()=>{
  const t=referenceTerrain;
  assert.equal(hash([Array.from(t.dirtMask),Array.from(t.rockMask),t.trailSegments,t.terrainTileDescriptors().map(tile=>[t.terrainTileData(tile,1),t.waterTileData(tile)])]),reference.terrain);
});
test("reference worlds preserve complete layout, dungeon, wildlife and compact save facts for four seeds",()=>{
  for(const [key,expected] of Object.entries(reference.seeds)){
    const seed=Number(key),layout=generateLayout(seed),d=dungeonLayout(layout),world=createWorld(seed,layout);
    assert.equal(definitionForLayout(layout).terrain,referenceTerrain);
    assert.deepEqual([hash(layout),hash(d),hash(world.wildlife),hash(persistentCheckpoint(world))],expected,"seed "+seed);
    if(seed===42){
      const copy=restoreWorld(persistentCheckpoint(world));
      assert.equal(copy.seed,seed);assert.deepEqual(copy,world);
      assert.equal(definitionForLayout(layoutForWorld(copy)).terrain,referenceTerrain);
    }
  }
});
test("independent geography fields cannot accidentally alter the reference or each other",()=>{
  const a=structuredClone(referenceGeography),b=structuredClone(referenceGeography);
  a.hills.broadSeed=40;b.hills.broadSeed=41;
  // An alternate authored river corridor is sampled and rasterized by its
  // own field, rather than the old hardcoded eastern bounds.
  for(const recipe of [a,b]){
    for(const reach of recipe.watercourse.reaches)reach[0]-=27;
    recipe.watercourse.bounds.minX-=27;recipe.watercourse.bounds.maxX-=27;
  }
  const first=createTerrainField(a),second=createTerrainField(b),x=31,z=33;
  assert.notEqual(first.terrainHeight(x,z),second.terrainHeight(x,z));
  assert.notEqual(referenceTerrain.terrainHeight(x,z),first.terrainHeight(x,z));
  const zw=12,xw=first.waterProfile(zw).x;
  assert(first.waterAt(xw,zw)?.depth>.08);assert(!referenceTerrain.waterAt(xw,zw));
  assert(!first.clearOfWater(xw,zw,.1));
  assert.equal(terrainForGeography(referenceGeography),referenceTerrain);
  assert(Object.isFrozen(referenceGeography.routes[0][0]));
});
test("world identity and legacy dungeon upgrades are explicit, invalid seed URLs do not affect rooms",()=>{
  assert.equal(worldDefinition(42,44).seed,42);
  assert.throws(()=>worldDefinition(42,45));
  assert.throws(()=>worldDefinition(-1,44));
  assert.deepEqual([39,40,41,42,43,44].map(checkpointLayoutVersion),[39,40,41,44,44,44]);
  assert.equal(parseWorldSeed("4294967295"),4294967295);
  for(const invalid of ["","-1","1.2","1e2","4294967296","NaN"])assert.equal(parseWorldSeed(invalid),null);
  assert.equal(seedFromUrl("https://game.example/?seed=123"),123);
  assert.equal(seedFromUrl("https://game.example/?seed=-1"),0);
  const url=previewWorldUrl("https://game.example/?room=old&server=url&create=1&x=1",42);
  assert.equal(url.search,"?x=1&seed=42");
  assert.equal(previewWorldUrl(url,0).search,"?x=1");
});
