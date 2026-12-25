let uploads=0,active=false;
export function enableBufferMetrics(value){active=value;uploads=0;}
export function countBufferUpload(){if(active)uploads++;}
export function drainBufferUploads(){const count=uploads;uploads=0;return count;}
