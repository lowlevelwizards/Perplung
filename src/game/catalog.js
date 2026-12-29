// Shared authored dimensions and palette for generation and presentation.
export const stickSize={length:.53,thickness:.46,variation:.055,handScale:.83};
export const potSize=.73;
export const basketSize=.84;
// The same catalog drives weighted discoveries, dynamic rendering and replication.
export const basketLoot=Object.freeze([
  {kind:"cloth",weight:65,scale:.24},
  {kind:"thread",weight:25,scale:.28},
  {kind:"rope",weight:10,scale:.22}
]);
export const basketLootKinds=basketLoot.map(row=>row.kind);
export const fishKinds=Object.freeze(["minnow","perch","trout","carp"]);
export const fishScale=Object.freeze({minnow:.18,perch:.28,trout:.36,carp:.43});
export const fishSizeScale=Object.freeze({small:.72,medium:1,large:1.48});
export const isFish=kind=>fishKinds.includes(kind);
export const fishUnits=item=>isFish(item?.kind)?({small:1,medium:2,large:3}[item.sizeClass]??1):1;
export const bulkyFish=item=>isFish(item?.kind)&&item.sizeClass==="large"&&item.kind!=="minnow";
// Species-specific shapes share one authored feather asset/placement family.
export const featherStyles=Object.freeze({
  robinFeather:{name:"Robin feather",scale:.29,base:"#AF7951",tip:"#D7864F",side:"#905B46",shaft:"#E7BC87",width:.28,curve:.065},
  blueTitFeather:{name:"Blue tit feather",scale:.285,base:"#698C9B",tip:"#559CBD",side:"#3F7096",shaft:"#C0D7D2",width:.235,curve:.095},
  blackbirdFeather:{name:"Blackbird feather",scale:.34,base:"#575667",tip:"#444454",side:"#363947",shaft:"#A2919A",width:.23,curve:.045}
});
export const featherKinds=Object.freeze(Object.keys(featherStyles));
export const featherFallSeconds=(fromY,toY)=>Math.min(3.2,.85+Math.max(0,fromY-toY)*.65);
export const craftedMeshKinds=["basket","openBasket",...basketLootKinds,"torch","rod","leafCache","relicCache","relic",...fishKinds,...featherKinds];
export const dynamicCraftKinds=craftedMeshKinds.filter(kind=>kind!=="basket");
export const dynamicCraftItem=kind=>dynamicCraftKinds.includes(itemMeshKind(kind));
export const renewableMeshKinds=Object.freeze(["stick","branch","forkedStick","stone","mushroom","berry"]);
export const renewableGroup=kind=>["stick","branch","forkedStick"].includes(kind)?"wood":renewableMeshKinds.includes(kind)?kind:null;
export const dynamicWorldItem=kind=>dynamicCraftItem(kind)||renewableMeshKinds.includes(kind);
export const blackberryBushScale=1.28;
export const berryShape=Object.freeze({bottom:-.522,stemY:.98,stemZ:0});
export const stonePalette = {
  gray: "#999999",
  dustyTan: "#B4A18A",
  slate: "#7F8D98",
  olive: "#929780",
  chalk: "#C7C1B5",
  rose: "#AE938D"
};

// Shared foliage hues for leaf cards and moss.
export const foliagePalette=["#58954D","#639F51","#72AD58","#7BB45C","#538D4D"];

// Shared warm toasted tint for a cooked mushroom, applied to its original colors.
export const cookedMushroomTint=[.68,.50,.37];
export const cookedFishTint=[.78,.59,.43];

// Stable authored visual families, independent of collectible identities.
export const rockShapes=["round","slab","upright","fractured","irregular"];

// A spent torch is a distinct item type using the same physical mesh.
export const isTorchKind=kind=>kind==="torch"||kind==="burntTorch";
export const itemMeshKind=kind=>isTorchKind(kind)?"torch":kind;
