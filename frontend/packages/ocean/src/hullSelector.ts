import { CONTACT_HULLS } from './wake';
import { waterline } from './wakeGeometry';

// Only shared texels need both distances. Evaluate the same two capsules as
// WakeField.maskDistance at the live water point, then shade just one hull.
export const hullSelectorGLSL = `
      int index=(slots&15)-1;
      if(slots>15){
        int other=(slots>>4)-1;
        if(other<${CONTACT_HULLS} && hullSizes[other].x>0.){
          if(index<0 || index>=${CONTACT_HULLS} || hullSizes[index].x<=0.) index=other;
          else {
            vec4 a=hullPoses[index], b=hullPoses[other];
            vec2 dx=p.x-vec2(a.x,b.x), dz=p.y-vec2(a.y,b.y);
            vec2 sine=vec2(a.z,b.z), cosine=vec2(a.w,b.w);
            vec2 along=dx*sine+dz*cosine, across=dx*cosine-dz*sine;
            vec2 lengths=vec2(hullSizes[index].x,hullSizes[other].x);
            vec2 r=${waterline.halfBeam}*vec2(hullSizes[index].y,hullSizes[other].y);
            vec2 past=max(vec2(0.),max(${waterline.stern}*lengths+r-along,along-${waterline.bow}*lengths+r));
            vec2 gap=sqrt(across*across+past*past)-r;
            if(gap.y<gap.x) index=other;
          }
        }
      }`;
