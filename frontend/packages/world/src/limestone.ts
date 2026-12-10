/** Regional mineral pigment shared by the continuous shore and its detached talus. */
export const limestoneWashGLSL = `
void sampleLimestone(sampler2D pigment, vec2 xz, out vec3 broad, out vec4 ground){
  broad=texture2D(pigment,xz/317.+vec2(.31,.77)).rgb;
  ground=texture2D(pigment,xz/49.+.14*broad.gb);
}
vec3 exposedBedWash(float broad, float ground){
  vec3 ochre=mix(vec3(1.,.92,.76),vec3(1.),smoothstep(.25,.78,broad));
  return ochre*clamp(.90+.58*(broad-.5)+.28*(ground-.5),.74,1.25);
}
// Detached talus keeps the bounded vertex wash used by the prop material.
vec3 limestoneWash(float broad, float ground){
  vec3 stain=mix(vec3(1.,.945,.928),vec3(1.),smoothstep(.25,.78,broad));
  return min(vec3(.897),stain*max(.74,.90+.46*(broad-.5)+.24*(ground-.5)));
}
`;
