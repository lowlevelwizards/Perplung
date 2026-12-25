// Touch-only response curve. The shared motor still owns the four gaits,
// speed, stamina and animation; keyboard and automatic approaches are unchanged.
export const thumbstickDeadZone=.08;
const response=[
  [thumbstickDeadZone,0],
  [.38,.32], // relaxed -> steady
  [.70,.60], // steady -> jog
  [.92,.86], // jog -> run
  [1,1]
];
export function thumbstickStrength(radius){
  if(radius<=thumbstickDeadZone)return 0;
  if(radius>=1)return 1;
  let i=1;while(radius>response[i][0])i++;
  const [x0,y0]=response[i-1],[x1,y1]=response[i];
  return y0+(y1-y0)*(radius-x0)/(x1-x0);
}
export const thumbstickTravel=(baseDiameter,knobDiameter)=>Math.max(1,(baseDiameter-knobDiameter)*.5-3);
