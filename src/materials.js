// One finish convention for natural props and leather.
export function setGloss(material,gloss=.15){
  material.specularColor=new BABYLON.Color3(gloss,gloss,gloss);
  material.specularPower=8+gloss*88;
  return material;
}
