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
export const craftedMeshKinds=["basket","openBasket",...basketLootKinds,"torch","rod","leafCache","relicCache","relic",...fishKinds];
export const dynamicCraftKinds=craftedMeshKinds.filter(kind=>kind!=="basket");
export const dynamicCraftItem=kind=>dynamicCraftKinds.includes(itemMeshKind(kind));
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
