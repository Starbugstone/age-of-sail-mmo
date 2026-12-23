import { kelvinSpread, loft, waterline } from './wakeGeometry';
import { chopTileM, packetTileM, rippleTileM } from './windVisuals';

// Keep the CPU spray and fragment footprint on the same sections of the loft.
// A smooth end cap in the fragment lets foam run past the last solid frame.
const centre = loft.sections.map(([a, b]) => `${a}+${b}*height`).reduce((a, b) => `min(${a},${b})`);

/** The hull reads the chop and the ripples for itself, before the open sea has fetched its own. */
export const hullNoiseGLSL = `
      float lod=log2(max(1.,dist*.03)),nearWater=1.-smoothstep(72.,185.,dist);
      vec3 longRipple=textureLod(packetMap,oceanUV/${packetTileM}.+vec2(packetDrift.x,0.),0.).rgb;
      vec3 chop=textureLod(chopMap,crossTurn*oceanUV/${chopTileM}+chopDrift+(longRipple.rg-.5)*.075,lod).rgb;
      vec3 ripples=nearWater*(textureLod(chopMap,oceanUV*vec2(1.,.69)/${rippleTileM}+vec2(rippleDrift,0.),lod+2.).rgb-.5);
      float swirl=.17+.20*longRipple.r+.46*chop.b+.26*ripples.b,broken=smoothstep(.35,.68,swirl);`;

export const hullWaterGLSL = `
      vec4 hullPose=hullPoses[index], hullSize=hullSizes[index], attitude=hullAttitudes[index];
      float lengthM=hullSize.x, beamM=hullSize.y, speed=hullSize.z;
      vec2 relative=p-hullPose.xy;
      vec2 forward=hullPose.zw, right=vec2(forward.y,-forward.x);
      float lateral=dot(relative,right), longitudinal=dot(relative,forward);
      // Undo the hull's pitch, then roll. The water and the moving planks
      // meet at a different station and breadth on each side of the ship.
      vec2 cs=sqrt(max(vec2(0.),1.-attitude.xy*attitude.xy));
      float dyHull=surfacePos.y-attitude.z;
      float raised=dyHull*cs.x-longitudinal*attitude.x;
      float transverse=lateral*cs.y-raised*attitude.y;
      float along=(longitudinal*cs.x+dyHull*attitude.x)*hullSize.w;
      float height=clamp((raised*cs.y+lateral*attitude.y)/max(.6,lengthM/30.),-2.85,2.5);
      float acrossHull=abs(transverse), sideSign=sign(transverse);
      float stern=${waterline.stern}-${loft.sternRake}*height;
      float stem=${waterline.bow}+${loft.stemRake}*height;
      float sternDistance=(stern-along)*lengthM;
      float aft=(stem-along)*lengthM;
      float immersed=smoothstep(-${loft.liftClear},-${loft.liftStart},height);
      float slap=clamp(.65-1.6*dot(normal.xz,forward)+.18*height,.14,1.22);
      float crossFlow=attitude.w*sideSign;
      float fleck=.72*(chop.b-.5)+.52*(longRipple.r-.5)+.28*ripples.b;

      if(sternDistance>-.8 && sternDistance<${loft.counterRun}*beamM){
        // Water converges behind the rudder. Two ridges of entrained air
        // close around a darker channel and drift into the boat's curved trail.
        float run=sternDistance/beamM;
        float counter=(transverse-.32*attitude.w*max(0.,sternDistance))/beamM;
        float outer=abs(counter)+.07*fleck;
        float jet=smoothstep(-.8,.46,sternDistance)*(1.-smoothstep(.35,${loft.counterRun},run));
        float distanceToRim=outer-(.245-.13*smoothstep(-.08,.67,run)+.09*run);
        float rim=1.-smoothstep(.012,.115+.14*max(run,0.),abs(distanceToRim));
        float seat=jet*immersed*speed*(1.-smoothstep(.26,.55,outer));
        // The channel crosses the centreline during a turn. Blend its two
        // sides across the rudder so the froth has no hard seam down the middle.
        float turning=1.-.44*attitude.w*clamp(transverse/(.13*beamM),-1.,1.);
        rudder.x*=1.-seat*(.72-.33*rim);
        rudder.y=max(rudder.y,seat*(.65+.28*broken));
        wash=seat*(.2+.63*rim)*turning;
        contact=seat*turning*(.07+.75*rim)*(.53+.75*broken);
        waterlineShade=smoothstep(-.8,-.4,sternDistance)*(1.-smoothstep(-.4,1.9,sternDistance))
                      *(1.-smoothstep(.19,.42,outer));
        #ifndef WATER_LOW
        pressureSlope+=seat*rim*distanceToRim*(1.55*right*sign(counter)+.31*forward);
        #endif
      }
      if(sternDistance<1.1 && aft>-.85){
        bool fore=along>0.;
        float station=min(1.,abs(along)/(fore?stem:-stern));
        float q=station*station, q4=q*q, q8=q4*q4;
        vec3 taper=fore?vec3(${loft.fore.join(',')}):vec3(${loft.aft.join(',')})-vec3(${loft.flare.join(',')})*clamp(height,-2.,2.);
        float mid=min(.495,${centre});
        float breadth=beamM*mid*(1.-dot(taper,vec3(q,q4,fore?q8:q8*q8)));
        float side=acrossHull-breadth;
        float bow=smoothstep(.15,.43,along);
        float peel=smoothstep(.06,.44,-along);
        float ends=(1.-smoothstep(-.44,1.1,sternDistance))*smoothstep(-.85,.56,aft);
        float thrust=immersed*speed*clamp(.96+.52*crossFlow*(bow-peel)+.22*(slap-.62)*bow,.28,1.55);
        // The narrow shoulder shows first, before a hull has enough
        // way on to entrain a wide, foamy wake.
        float shoulderPush=bow*immersed*sqrt(speed)*(1.-speed)*(.56+.44*slap);
        thrust+=.57*shoulderPush;
        float width=.38+.49*breaking+(.46+1.47*bow+1.22*peel)*thrust;
        float fringe=(side+fleck)/width;
        float skirt=smoothstep(-1.28,-.38,side)*(1.-smoothstep(.0,1.13,fringe+.48*(swirl-.5)));
        float crest=.32*breaking*immersed+(.55+1.25*bow*slap+.60*peel)*thrust;
        float lip=1.-smoothstep(.035,.31+.24*bow,abs(side-.075+.38*fleck));
        float lace=lip*(.20*breaking*immersed+.85*thrust+.62*shoulderPush);
        #ifndef WATER_LOW
        // A face can break against a stopped hull. Leave dark gaps between
        // the crests and let the bright edge stand clear of the seam.
        float impact=immersed*smoothstep(.32,.82,breaking)*(.35+.65*slap);
        float edgeFoam=1.-smoothstep(.075,.57+.28*bow,abs(side-.21+.52*fleck));
        float strike=nearWater*ends*edgeFoam*min(1.,(1.35*impact+1.5*thrust)*broken);
        contact=max(contact,strike);
        #endif
        contact=max(contact,ends*(skirt*crest*(.33+.94*broken)+lace));
        // A buried shoulder carries aerated water aft along the actual
        // waterline. The higher rail and the receding face drain first.
        float burial=smoothstep(.28,1.56,height)*smoothstep(.24,.67,breaking);
        float collar=ends*burial*smoothstep(.015,.32,along)*slap;
        float reach=.38+.84*burial+.53*bow;
        float runOff=(side+.36*fleck+.28*(swirl-.5))/reach;
        contact+=collar*(1.-smoothstep(.0,.68,abs(runOff)))*(.51+.84*broken);
        wash+=collar*smoothstep(-.46,.06,runOff)*(1.-smoothstep(.16,1.24,runOff))*(.4+.68*broken);
        // In light airs the divergent arms form mostly beneath the hull.
        // Curl a thin line around the exposed stem until they take over.
        if(aft<.22*lengthM && speed<.42){
          float edge=length(vec2(max(0.,-aft),max(0.,side)))+.20*fleck;
          float curl=1.-smoothstep(.04,.44,abs(edge-.38));
          float run=1.-smoothstep(0.,.22*lengthM,max(0.,aft));
          float push=shoulderPush*run*(1.-smoothstep(.29,.42,speed));
          contact+=push*curl*(.94+.72*broken);
          wash+=push*(1.-smoothstep(.21,.83,edge))*(.48+.38*swirl);
        }
        // A broken skirt opens out behind each shoulder. The windward
        // rail presses harder into a rising face than the lifted rail.
        float feather=smoothstep(-.58,.04,fringe)*(1.-smoothstep(.22,1.52,fringe));
        wash=max(wash,ends*feather*(.095*breaking*immersed+thrust*(.29+.7*bow+.36*peel))*(.5+.66*broken));
        vec2 toSun=mix(moonDir,sunDir,day).xz;
        float lee=lateral*dot(toSun,right);
        float shadeWidth=1.5+3.1*smoothstep(-.1,2.,-lee);
        hullShade=ends*(1.-smoothstep(-.25,shadeWidth,side+.46*(swirl-.5)));
        waterlineShade=max(waterlineShade,ends*(1.-smoothstep(-.24,1.14,side+.32*ripples.b)));
        #ifndef WATER_LOW
        waterlineShade*=1.-.85*strike;
        // The divergent pressure ridge follows the hull's shoulder, then hands over to the aged wave field.
        // Every extra live value here costs milliseconds on integrated GPUs. Time a storm after any edit.
        float arm=min(abs(lateral)-${waterline.bowOffsetBeam}*beamM-${kelvinSpread}*aft,side-.36);
        float widthM=.1*beamM+.032*max(aft,0.);
        float offset=arm/widthM+1.23*(swirl-.5)+.52*(chop.b-.5)+.29*ripples.r;
        if(abs(offset)<3.5 && speed>.03){
          float shoulder=exp(-.5*offset*offset)*(1.-smoothstep(3.,3.5,abs(offset)));
          float train=(speed-.03)*smoothstep(-.3,1.8,aft)*smoothstep(stern,stern+.105,along);
          train*=mix(1.,immersed*(1.10+.66*slap+.43*crossFlow),bow);
          pressureSlope+=train*offset*shoulder*(.26+.18*broken)
                        *(right*sign(lateral)+${kelvinSpread}*forward);
          contact+=train*shoulder*(.80+broken)*(1.-.62*smoothstep(.34,.95,aft*hullSize.w));
        }
        #endif
      }`;
