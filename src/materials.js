// One finish convention for natural props and leather.
export const defaultGloss=.12;
export function setGloss(material,gloss=defaultGloss){
  material.specularColor=new BABYLON.Color3(gloss,gloss,gloss);
  material.specularPower=8+gloss*88;
  return material;
}
