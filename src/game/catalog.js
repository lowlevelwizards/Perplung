// Shared authored dimensions and palette for generation and presentation.
export const stickSize={length:.53,thickness:.46,variation:.055,handScale:.83};
export const potSize=.73;
export const basketSize=.84;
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

// Stable authored visual families, independent of collectible identities.
export const rockShapes=["round","slab","upright","fractured","irregular"];

// A spent torch is a distinct item type using the same physical mesh.
export const isTorchKind=kind=>kind==="torch"||kind==="burntTorch";
export const itemMeshKind=kind=>isTorchKind(kind)?"torch":kind;
