/** Regional mineral pigment shared by the continuous shore and its detached talus. */
export const limestoneWashGLSL = `
void sampleLimestone(sampler2D pigment, vec2 xz, out vec3 broad, out vec4 ground){
  broad=texture2D(pigment,xz/317.+vec2(.31,.77)).rgb;
  ground=texture2D(pigment,xz/49.+.14*broad.gb);
}
vec3 limestoneWash(float broad, float ground){
  vec3 ochre=mix(vec3(1.,.90,.73),vec3(1.),smoothstep(.40,.64,broad));
  return ochre*clamp(.842+.50*(broad-.5)+.22*(ground-.5),.71,1.07);
}
`;
