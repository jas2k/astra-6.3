#include <metal_stdlib>
using namespace metal;
struct Frame {
    float4 eye,rt,up,fw,light,lx,ly,screen,sample,head,solar;
};
struct VertexData {
    packed_float3 p,n;
    float u,v;
    packed_float3 color;
    float mat;
};
struct Instance { float4 shift,stretch,dye; };
struct Varyings {
    float4 clip [[position]];
    float3 pos;
    half3 n;
    float2 uv;
    half3 c;
    int m [[flat]];
};
constexpr sampler tile(address::repeat,filter::linear,mip_filter::linear);
constexpr sampler filt(address::clamp_to_edge,filter::linear,mip_filter::linear);
constexpr sampler samp(address::clamp_to_edge,filter::linear);
constexpr sampler pointS(address::clamp_to_edge,filter::nearest);
constexpr sampler shadowS(address::clamp_to_edge,filter::linear,compare_func::less_equal);
constant float3 warm=float3(1,.406,.128);
constant float3 daylight=float3(.236,.326,.433);
constant float3 sunlight=float3(5.4,2.49,.861);
constant float nearPlane=.18f;
constant float pi=3.14159265359f;
// Reject an unrepresentable sample before any bilinear or bloom operation
// can distribute it over adjacent pixels. Use IEEE-754 bits so that fast
// math cannot optimize the test away, even on a degenerate triangle.
inline float3 cleanHDR(float3 c){
    bool3 invalid=(as_type<uint3>(c)&0x7f800000u)==0x7f800000u;
    return clamp(select(c,float3(0),invalid),0.f,96.f);
}
inline float3 safeUnit(float3 x){return x*rsqrt(max(1.e-18f,dot(x,x)));}
inline float sq(float x){return x*x;}
inline float p5(float a){return a*a*a*a*a;}
inline float h12(float2 p){
    float3 s=fract(p.xyx*float3(.1031,.103,.0973));
    s+=dot(s,s.yzx+33.33);
    return fract((s.x+s.y)*s.z);
}
inline float n2(float2 p){
    float2 a=floor(p),b=fract(p);b=b*b*(3-2*b);
    return mix(mix(h12(a),h12(a+float2(1,0)),b.x),mix(h12(a+float2(0,1)),h12(a+1),b.x),b.y);
}
inline float fBm(float2 p){return n2(p)*.57+n2(p*2.17+24)*.29+n2(p*5.03+12)*.14;}
inline float3 projectShadow(float3 p,constant Frame& f){
    return float3((dot(p,f.lx.xyz)+95)/600,(38-dot(p,f.ly.xyz))/120,(1200-dot(p,f.light.xyz))/1450);
}
inline float2 project(float3 d,constant Frame& f){
    return .5+float2(.5*dot(d,f.rt.xyz)/f.rt.w,-.5*dot(d,f.up.xyz)/f.up.w)/dot(d,f.fw.xyz);
}
inline float3 ray(float2 uv,constant Frame& f){
    return f.fw.xyz+f.rt.xyz*((2*uv.x-1)*f.rt.w)+f.up.xyz*((1-2*uv.y)*f.up.w);
}
inline float3 moveTree(float3 p,float4 rot){
    return float3(p.x*rot.x-p.z*rot.y,p.y,p.z*rot.x+p.x*rot.y);
}
inline Varyings transform(const device VertexData *vertices,const device Instance *models,
                         constant Frame& f,uint i,uint model,bool shadow){
    VertexData v=vertices[i];Instance local=models[model];
    float3 scale=local.stretch.zwz*local.shift.w;
    float3 p=local.shift.xyz+moveTree(float3(v.p)*scale,local.stretch);
    float3 n=moveTree(float3(v.n)/scale,local.stretch);
    float4 clip;
    if(v.mat==15){
        float t=f.eye.w-31.f,i=v.u;
        float flank=(int(i)%2==1?-1.f:1.f);
        float rank=floor((i+1)*.5);
        float phase=i*1.72+t*(19.44+.084*i);
        float glide=.16+.84*smoothstep(-.4,.22,sin(t*1.92+.84*i));
        float bank=.067*sin(t*1.43+.75*i);
        float lift=sin(phase)*.56*glide;
        if(v.v>0){
            float upper=lift+.125+bank*sign(p.z);
            float lower=.69*sin(phase-.91)*glide-.063+bank*sign(p.z);
            float a=min(abs(p.z),.43),b=max(0.f,abs(p.z)-.43);
            p.y+=sin(upper)*a+sin(lower)*b;
            p.z=sign(p.z)*(cos(upper)*a+cos(lower)*b);
            p.x+=.049*sin(phase-1.6)*glide*b;
        }
        p.y-=.056*lift;
        p.x-=rank*4.86+.84*sin(i*8.435);
        p.z+=rank*flank*3.28+.67*sin(i*6.925);
        p.y+=.75*flank*rank+.56*sin(t*.71+i*4.1);
        p=moveTree(p,float4(.913,.408,0,0))+float3(-47+10.53*t,24+.42*t,551+4.71*t);
        if(shadow)p.y=-256;
    }
    if(shadow) {
        float3 s=projectShadow(p,f);clip=float4(s.x*2-1,1-2*s.y,s.z,1);
    }else{
        float3 rel=p-f.eye.xyz;
        float z=dot(rel,f.fw.xyz);
        float2 xy=float2(dot(rel,f.rt.xyz)/f.rt.w,dot(rel,f.up.xyz)/f.up.w);
        xy+=float2(-2,2)*f.screen.zw/f.screen.xy*z;
        clip=float4(xy,nearPlane,z);
        
        
    }
    Varyings o;o.clip=clip;o.pos=p;o.n=half3(normalize(n));o.uv=float2(v.u,v.v);
    o.c=half3(float3(v.color)*local.dye.xyz);o.m=int(v.mat);
    return o;
}
#define VERT_IN const device VertexData *vs [[buffer(0)]], const device Instance *ins [[buffer(1)]], constant Frame& f [[buffer(2)]], uint i [[vertex_id]], uint model [[instance_id]]
vertex Varyings vert(VERT_IN){return transform(vs,ins,f,i,model,false);}
vertex Varyings lightVert(VERT_IN){return transform(vs,ins,f,i,model,true);}
#define FOLIAGE texture2d<float> pine [[texture(0)]], texture2d<float> brush [[texture(1)]], texture2d<float> aspen [[texture(2)]], texture2d<float> fir [[texture(3)]], texture2d<float> gold [[texture(8)]]
inline float4 leaves(int m,float2 uv,texture2d<float> pine,texture2d<float> brush,texture2d<float> aspen,texture2d<float> fir){
    if(m==2)return pine.sample(filt,uv);
    if(m==5)return brush.sample(filt,uv);
    if(m==6)return aspen.sample(filt,uv);
    return fir.sample(filt,uv);
}
fragment void shadeShadow(Varyings v [[stage_in]],FOLIAGE){
    if(v.m==2||v.m==14||(v.m>=5&&v.m<=7)){
        float a=v.m==14?gold.sample(filt,v.uv).w:leaves(v.m,v.uv,pine,brush,aspen,fir).w;
        if(a<.14+.57*h12(v.clip.xy))discard_fragment();
    }
}
inline float lightAt(float3 p,float3 n,depth2d<float> depth,constant Frame& f,float bias=0){
    float3 sc=projectShadow(p+n*.034,f);
    if(any(sc.xy<0)||any(sc.xy>1))return .7;
    // Slope correction at shallow incident angles, soft edges via hardware PCF.
    float2 d=float2(.78/depth.get_width(),.78/depth.get_height());
    float ref=sc.z-(bias+.029)/1450;
    float blocker=depth.sample(pointS,sc.xy);
    // Disk-light penumbra widens with blocker separation. Stratify over the shutter.
    float radius=clamp((ref-blocker)*1450*.0055,0.f,.31f);
    if(radius>.014){
        float a=2*pi*fract(f.sample.x*.61803399f+.33);
        float2 offset=float2(cos(a),sin(a))*radius*sqrt(f.sample.w);
        sc.xy+=offset/float2(600,120);
        float slope=dot(n,f.light.xyz);
        ref+=(dot(f.lx.xyz,n)*offset.x-dot(f.ly.xyz,n)*offset.y)/(max(.089,slope)*1450);
    }
    float dy=clamp(dot(n,f.ly.xyz)/max(.093,dot(n,f.light.xyz)),-9.f,9.f)*(120*d.y/1450);
    float a=depth.sample_compare(shadowS,sc.xy+d,ref-dy);
    float b=depth.sample_compare(shadowS,sc.xy-d,ref+dy);
    float c=depth.sample_compare(shadowS,sc.xy+d*float2(-1,1),ref-dy);
    float e=depth.sample_compare(shadowS,sc.xy+d*float2(1,-1),ref+dy);
    return .25*(a+b+c+e);
}
inline float3 haze(float3 c,float d,float3 r,constant Frame& f){
    float l=saturate(dot(r,f.light.xyz));
    float glow=pow(l,7.f);
    float3 farColor=mix(float3(.143,.136,.15),float3(.51,.198,.087),glow);
    return mix(c,farColor,1-exp(-max(d-20.f,0.f)*.00385f));
}
fragment half4 shade(Varyings v [[stage_in]],constant Frame& f [[buffer(0)]],FOLIAGE,
    texture2d<float> bark [[texture(4)]],texture2d<float> whitewood [[texture(9)]],texture2d<float> moss [[texture(10)]],texture2d<float> stone [[texture(5)]],depth2d<float> depth [[texture(6)]]){
    float3 p=v.pos;
    float3 n=safeUnit(float3(v.n));
    int m=v.m;
    if(f.light.w>0 && (p.y<-.7||m==4))discard_fragment();
    if(m==3){
        if(f.light.w<=0)return half4(half2(n.xz),half(v.uv.x),-1);
        float3 c=moss.sample(tile,p.xz*.217).rgb;
        float3 diffuse=daylight*(.67+.33*n.y)+sunlight*lightAt(p,n,depth,f,.085)*saturate(dot(n,f.light.xyz));
        return half4(half3(haze(c*c*diffuse,distance(p,f.eye.xyz),normalize(p-f.eye.xyz),f)),1);
    }
    if(m==4)return half4(0,0,0,-2);
    float3 base=float3(v.c);
    float3 vdir=normalize(f.eye.xyz-p);
    float3 L=f.light.xyz;
    float d=distance(f.eye.xyz,p);
    float back=saturate(dot(-vdir,L));
    bool leaf=(m==14||m==2||(m>=5&&m<=7));
    if(leaf){
        float4 t=m==14?gold.sample(filt,v.uv):leaves(m,v.uv,pine,brush,aspen,fir);
        float seed=fract(52.982*.999*fract(dot(v.clip.xy,float2(.06711056,.00583715)))+f.sample.w);
        if(t.a<.056f+.79f*seed)discard_fragment();
        float3 real=min(t.rgb/max(.055f,t.a),1.f);
        base*=real*real;
        // Tissue absorption and forward transmission.
        if(m==14)base*=float3(.66,.8,1.0);
        if(m==6)base*=float3(.61,.71,.83);
        if(m==5)base*=float3(.78,.89,.92);
        if(m==2||m==7)base*=float3(.63,.77,.84);
    }else if(m==13){
        float3 skin=whitewood.sample(tile,v.uv).rgb;
        base*=skin*skin*.79;
    }else if(m==1){
        float3 skin=bark.sample(tile,v.uv*float2(1,.57)).rgb;
        base*=skin*skin*float3(.77,.74,.72);
    }else if(m==8){
        float3 geo=safeUnit(cross(dfdx(p),dfdy(p)));
        if(dot(n,geo)<0)geo=-geo;
        n=normalize(mix(n,geo,.29));
        float3 axis=abs(n);axis*=axis;axis*=axis;axis/=max(.00001f,axis.x+axis.y+axis.z);
        float3 al=stone.sample(tile,p.yz*.55).rgb*axis.x+stone.sample(tile,p.xz*.55).rgb*axis.y+stone.sample(tile,p.xy*.55).rgb*axis.z;
        base*=al*al*float3(.88,.97,1.04);
    }else if(m==12){
        float3 c=bark.sample(tile,v.uv*.58).rgb;base*=c*1.6;
    }
    float NoL=dot(n,L);
    float sun=lightAt(p,n,depth,f,leaf?.084:0);
    float sky=.65+.35*n.y;
    float3 fill=daylight*sky+float3(.084,.048,.023)*(1-sky);
    float3 light=fill+sunlight*(sun*saturate(NoL));
    if(leaf||m==9){
        float rad=(m==2||m==7)?.31:(m==5?.52:.83);
        float translucence=rad*(.16+.94*pow(back,5.f));
        float scatter=.17+.32*abs(NoL);
        light=fill*.93+sunlight*(sun*(scatter+translucence));
    }else if(m==11)light+=.31;
    float3 c=base*light;
    if(m==15)c=base*.25;
    if(m==1||m==8||m==13){
        float3 h=safeUnit(L+vdir);
        c+=sun*sunlight*.018*pow(saturate(dot(h,n)),21.f);
    }
    return half4(half3(cleanHDR(haze(c,m==15?.47*d:d,-vdir,f))),1);
}

inline float3 environment(float3 r,constant Frame& f,texture2d<float> alpine,float lod,bool disk){
    float az=atan2(r.x,r.z), el=asin(clamp(r.y,-1.f,1.f));
    // Distant cylindrical panorama. Parallax corresponds to an anchor 12 km away.
    float2 uv=float2(.475+az*.665,.86-el*2.35);
    uv.x+=.665*(f.eye.x*cos(az)-f.eye.z*sin(az))/12200.f;
    uv.x+=smoothstep(.15,.35,el)*.000083*f.eye.w;
    if(uv.y<.14f)uv.y=.14f*exp((uv.y-.14f)/.14f);
    uv.x=1-abs(fract(uv.x*.5)*2-1);
    float3 srgb=alpine.sample(filt,uv,level(lod)).rgb;
    float3 detail=alpine.sample(filt,uv,level(1.85+lod)).rgb;
    srgb=max(srgb+(srgb-detail)*.34,0.f);
    float3 col=srgb*srgb;
    float l=dot(col,float3(.27,.58,.15));
    col=mix(l,col,.89f);
    col=col*(.73+.73*l+.58*l*l);
    // Merge the lowest part of the landscape with the same aerial
    // perspective as the last treeline, including small canopy openings.
    col=mix(col,haze(float3(.061,.049,.043),610,r,f),1-smoothstep(-.01,.077,el));
    float a=length(r-f.light.xyz);
    float halo=1/(.029+a*a*185);
    col+=warm*(halo*.36)+float3(.082,.048,.012)*exp(-a*3.9);
    col=mix(col,float3(.18,.29,.48),smoothstep(.404,.70,el));
    if(disk)col+=float3(66,48,25)*(1-smoothstep(.00677,.00754,a));
    return col;
}
struct Canvas{float4 clip [[position]];};
vertex Canvas fullscreen(uint i [[vertex_id]]){
    Canvas o; o.clip=float4(float(i==1)*4-1,float(i==2)*4-1,0,1);return o;
}
fragment half4 horizon(Canvas v [[stage_in]],constant Frame& f [[buffer(0)]],texture2d<float> alpine [[texture(7)]]){
    float3 r=normalize(ray((v.clip.xy+f.screen.zw)/f.screen.xy,f));
    return half4(half3(environment(r,f,alpine,0,f.light.w==0)),1);
}
kernel void measure(depth2d<float> depth [[texture(0)]],device float *reading [[buffer(1)]],
                    constant Frame& f [[buffer(0)]],uint i [[thread_index_in_threadgroup]]){
    threadgroup float hits[256];
    float2 v=float2(cos(float(i)*2.39996),sin(float(i)*2.39996))*sqrt((i+.5f)/256.f);
    float2 uv=f.solar.xy+v*float2(1,f.screen.x/f.screen.y)*f.solar.z;
    hits[i]=float(depth.sample(pointS,uv)==0);
    threadgroup_barrier(mem_flags::mem_threadgroup);
    for(int s=128;s>=1;s/=2){
        if(i<uint(s))hits[i]+=hits[i+s];
        threadgroup_barrier(mem_flags::mem_threadgroup);
    }
    if(i==0){reading[0]=hits[0]/256;reading[1]=(f.sample.x==0?0:reading[1])+hits[0]/256/f.sample.y;}
}
// Trace secondary rays against the camera's depth surface, in perspective.
// Retain the directional environment for sky rays and off-screen misses.
inline float3 mirrorRay(float3 p,float3 r,float cone,float xi,float2 jitter,constant Frame& f,
               texture2d<float> scene,depth2d<float> depth,texture2d<float> alpine){
    float3 q=normalize(r+float3(jitter.x,jitter.y,0)*cone);
    float3 far=environment(q,f,alpine,clamp(log2(1+cone*670),0.f,6.f),false);
    float3 A=p-f.eye.xyz;
    float z=dot(A,f.fw.xyz),cosine=dot(q,f.fw.xyz);
    float2 a=project(A,f),b=project(q,f);
    if(cosine<.14)return far;
    float2 dest=b-a;
    float2 prev=a;
    for(int i=1;i<=38;i++){
        float t=(float(i)-.78*xi)/38.f;
        float2 uv=a+t*dest;
        if(any(uv<=0)||any(uv>=1))break;
        float zz=z/(1-t);
        float other=nearPlane/max(depth.sample(pointS,uv),1.e-6f);
        if(other<zz && other>z+.04f){
            float4 hit=scene.sample(pointS,uv);
            if(hit.a>=.5){
                float2 hi=uv,lo=prev;
                for(int j=0;j<3;j++){
                    float2 mid=(hi+lo)*.5;
                    if(depth.sample(pointS,mid)*zz>nearPlane&&scene.sample(pointS,mid).a>.5)hi=mid;
                    else lo=mid;
                }
                return min(scene.sample(pointS,hi).rgb,float3(3));
            }
        }
        prev=uv;
    }
    return far;
}
inline float3 land(float3 p,float3 r,float4 data,float d,float xi,float2 jitter,constant Frame& f,
               texture2d<float> scene,depth2d<float> depth,texture2d<float> alpine,
               depth2d<float> shadow,texture2d<float> road,texture2d<float> gravel,texture2d<float> duff,texture2d<float> lakeImage,depth2d<float> lakeDepth){
    float3 L=f.light.xyz;
    float dist=abs(data.z);
    bool water=data.w< -1.5;
    float3 n=float3(data.x,sqrt(saturate(1-dot(data.xy,data.xy))),data.y);
    float sun=lightAt(p,n,shadow,f,.085);
    float2 q=p.xz;
    float2 tex=float2(data.z,p.z);
    float miplevel=clamp(log2(1.42*d*1390/f.screen.x/4),0.f,7.f);
    float3 base;
    float wet=0,paint=0,grain=0;
    float cone=0;
    float3 diffuse=daylight*(.67+.33*n.y)+sunlight*sun*saturate(dot(n,L));
    if(water){
        float2 a=q*float2(.7,4.7);
        float wave=n2(a+f.eye.w*.45)+n2(1.91*a-f.eye.w*.77)-1;
        wave+=.34*(n2(a*4.29+f.eye.w*1.07)-.5);
        n=normalize(float3(.018*(n2(a)-.5),1,wave*.025));
        base=float3(.024,.043,.05);cone=.003;wet=.99;
    }else{
        float3 aggregate=road.sample(tile,tex*.263,level(miplevel)).rgb;
        float3 grit=gravel.sample(tile,q*.326,level(miplevel)).rgb;
        grain=aggregate.x-.32;
        float edge=3.54+.062*(n2(tex*9)-.5)+.113*(n2(tex*1.6f)-.5);
        float shoulder=smoothstep(edge-.049,edge+.064,dist);
        float wash=fBm(tex*float2(.78,.32));
        float patch=fBm(tex*float2(1.63,.88)+float2(4,27));
        float dark=n2(tex*.38);
        base=aggregate*aggregate*float3(.62,.705,.81);
        base*=.46+.47*wash+.49*dark;
        float rut=exp(-sq((abs(dist-1.64)-.84)*2.8));
        base*=1-.14*rut;
        // The rough edge of the road paint and occasional missing flakes.
        float feathers=.002+d*.00028;
        float damaged=.012*(grit.x-.4)+.007*(n2(tex*14)-.5);
        float side=1-smoothstep(.058-feathers,.058+feathers,abs(dist-3.18)+damaged);
        float middle=1-smoothstep(.047-feathers,.047+feathers,abs(dist-.089)+damaged);
        float dash=smoothstep(0,.026,fract((p.z+1.6)/10.7))*smoothstep(.42,.398,fract((p.z+1.6)/10.7));
        middle*=data.z<0?1:dash;
        float erosion=saturate(.76+3.46*grain+.96*(patch-.5));
        paint=saturate(side+middle)*erosion*.9;
        base=mix(base,mix(float3(.74,.406,.048),float3(.68,.655,.557),side),paint);
        float3 soil=grit*grit*float3(.84,.72,.69);
        float grass=smoothstep(3.91,5.67,dist+.48*n2(p.xz*4.11));
        float3 forest=duff.sample(tile,q*.223,level(miplevel)).rgb;
        soil=mix(soil,forest*forest*float3(.91,.95,.97)*(.23+wash*1.24),grass);
        base=mix(base,soil,shoulder);
        float streak=n2(tex*float2(6.8,.43));
        float value=.75*wash+.38*patch+.15*(dark-.5)-grain*.68+.071*rut+.087*(streak-.5);
        wet=smoothstep(.37,.765,value)*(1-shoulder*.86)*(1-.55*paint);
        float seam=smoothstep(3.7,4.6,dist);
        wet*=1-seam;
        cone=mix(.098,.0037,wet*wet);
        base*=1-.33*wet;
        if(dist>5.6)return haze(base*diffuse,d,r,f);
    }
    float3 diffuseRGB=base*diffuse;
    if(!water&&dist<3.64){
        // Asymmetric patches of rolled aggregate and repair seams.
        float2 uv=tex*float2(1.7,.32);
        float edgeNoise=(fBm(tex*float2(12.,2.15))-.5)*.064;
        float oldJoint=abs(tex.x-(.51f+.6f*n2(uv.yy)+edgeNoise));
        float fine=smoothstep(.35,.76,n2(uv.yy*.54+17))*(1-smoothstep(.006,.018+.00027*d,oldJoint));
        float crossSeam=abs(fract(.038*tex.y+.031*fBm(tex*1.73)+.16*fBm(tex*.187))-.5);
        float seal=(1-smoothstep(.00073,.0016+.000018*d,crossSeam))*smoothstep(.34,.58,n2(.34*tex));
        float mark=max(fine,seal)*(1-paint);
        diffuseRGB*=1-.56*mark;
        wet+=.18*mark;
    }
    float NV=saturate(dot(n,-r));
    float fresnel=.022+.978*p5(1-NV);
    float3 spec=float3(0);
    if(water||dist<4.64){
        float2 ripple=float2(n2(tex*float2(7,12)),n2(tex*float2(4,17)+18))-.5;
        if(!water)n=normalize(n+float3(ripple.x,0,ripple.y)*(.013+.032*(1-wet)));
        float3 ref=reflect(r,n);
        float intensity=water?.95:(.018+.52*wet*wet)*(1-.49*paint);
        intensity*=1-smoothstep(89.f,240.f,d)*.78;
        float3 env;
        if(water){
            float2 uv=project(r,f);
            float2 b=project(ref*float3(1,-1,1),f);
            float surfaceZ=dot(p-f.eye.xyz,f.fw.xyz);
            float k=saturate(1-lakeDepth.sample(pointS,uv)*surfaceZ/nearPlane);
            float2 delta=b-uv;
            float2 warped=uv+delta*k;
            if(lakeDepth.sample(pointS,warped)*surfaceZ>nearPlane)warped=uv;
            env=lakeImage.sample(samp,warped).rgb;
        }else env=mirrorRay(p,ref,cone,xi,jitter,f,scene,depth,alpine);
        spec+=fresnel*env*intensity;
        // Finite solar disc and a separate, wider microfacet lobe.
        float3 h=safeUnit(L-r);
        float rough=water?.024:mix(.159,.034,wet);
        float a=sq(rough);
        float nh=saturate(dot(h,n));
        float D=a/(pi*sq(1-(1-a)*sq(nh)));
        float G=NV/(NV+rough*.52);
        float sunniness=.014+.85*p5(1-saturate(dot(h,L)));
        float spark=water?.66:.041+.85*wet*wet;
        spec+=min(7.f,spark*sun*sunniness*D*G*.25/max(.04,NV))*sunlight*.24;
        float dSun=length(ref-L+float3(0,.002,0));
        spec+=sun*warm*(.06+.23*wet)*exp(-dSun*10.4);
    }
    return haze(diffuseRGB+spec,water?d*(.37f+.68f*smoothstep(79.f,175.f,d)):d,r,f);
}
inline float3 scatter(float3 r,float d,float xi,constant Frame& f,depth2d<float> shadow){
    float dl=saturate(dot(f.light.xyz,r));
    float phase=.052+.245*pow(dl,7.f)+.52*pow(dl,42.f);
    float limit=min(d,152.f);
    float dt=limit/24;
    float3 sc=projectShadow(f.eye.xyz,f);
    float3 delta=projectShadow(f.eye.xyz+r*dt,f)-sc;
    sc+=delta*xi;
    float sum=0;
    for(uint i=0;i<24;i++){
        float s=shadow.sample_compare(shadowS,sc.xy,sc.z);
        sum+=s*exp(-.0095*dt*(i+xi));
        sc+=delta;
    }
    float a=sum*dt*.00313;
    return warm*phase*a;
}
inline float occlusion(float2 uv,float z,float3 normal,float s,constant Frame& f,depth2d<float> depth){
    float px=.5/(f.rt.w*z);
    float accum=0;
    float3 origin=ray(uv,f)*z;
    float radius=min(1.74f,z*.12);
    float2 aspect=float2(1,f.screen.x/f.screen.y);
    float alpha=6.2831853*s;
    float2 d=float2(cos(alpha),sin(alpha));
    for(int i=0;i<12;i++){
        float r=.035+sq((i+.5)/12.f)*radius;
        float2 q=uv+d*aspect*px*r;
        float dz=nearPlane/max(.0001f,depth.sample(pointS,q));
        float3 diff=ray(q,f)*dz-origin;
        float distance2=dot(diff,diff);
        float ao=saturate(dot(diff,normal)*rsqrt(distance2+.0001)-.13);
        accum+=ao*saturate(1-distance2/sq(radius));
        d=float2(-.73736887*d.x+.67549029*d.y,-.67549029*d.x-.73736887*d.y);
    }
    return 1-min(.77f,accum*.169f)*(1-smoothstep(42.f,91.f,z));
}
inline float2 lensUV(float2 uv,constant Frame& f){
    float2 wiggle=float2(.64*f.head.x+f.head.z*.61, -f.head.y*1.37-f.head.w);
    return (uv-.5)*.964+.5+wiggle+float2(0,.013);
}
kernel void integrate(constant Frame& f [[buffer(0)]],const device float *reading [[buffer(1)]],
                      texture2d<float> scene [[texture(0)]],depth2d<float> depth [[texture(1)]],
                      texture2d<float> alpine [[texture(2)]],depth2d<float> shadow [[texture(3)]],
                      texture2d<float> road [[texture(4)]],texture2d<float> gravel [[texture(5)]],
                      texture2d<float> cabin [[texture(6)]],texture2d<float,access::read_write> sum [[texture(7)]],texture2d<float> duff [[texture(8)]],texture2d<float> lakeImage [[texture(9)]],depth2d<float> lakeDepth [[texture(10)]],
                      uint2 gid [[thread_position_in_grid]]){
    if(any(gid>=uint2(f.screen.xy)))return;
    float2 uv=(float2(gid)+.5+f.screen.zw)/f.screen.xy;
    float3 rayV=ray(uv,f);
    float3 r=normalize(rayV);
    float z=nearPlane/max(.00001f,depth.read(gid));
    float3 p=f.eye.xyz+rayV*z;
    float d=length(rayV)*z;
    float s=fract(52.982*.999*fract(dot(float2(gid),float2(.06711056,.00583715))));
    float xi=fract(s+f.sample.w);
    float2 j=fract(float2(s,h12(float2(gid)))+f.sample.x*float2(.75487767,.56984029));
    float2 jitter=cos(2*pi*j.x+float2(0,1.5708))*sqrt(-log(max(.0002,j.y)));
    float4 data=scene.read(gid);
    float3 rgb=data.rgb;
    if(data.a<0)rgb=land(p,r,data,d,xi,jitter,f,scene,depth,alpine,shadow,road,gravel,duff,lakeImage,lakeDepth);
    if(z<91.f&&data.a> -1.5){
        float3 n;
        if(data.a<0)n=float3(data.x,sqrt(saturate(1-dot(data.xy,data.xy))),data.y);
        else {
            float2 e=1/f.screen.xy;
            float zx=nearPlane/max(.0001f,depth.sample(pointS,uv+float2(e.x,0)));
            float zy=nearPlane/max(.0001f,depth.sample(pointS,uv+float2(0,e.y)));
            float3 a=ray(uv+float2(e.x,0),f)*zx-rayV*z,b=ray(uv+float2(0,e.y),f)*zy-rayV*z;
            float3 t=cross(a,b);
            n=t*rsqrt(max(1.e-15f,dot(t,t)));
            if(abs(zx-z)+abs(zy-z)>.42)n=0;
        }
        rgb*=occlusion(uv,z,n,xi,f,depth);
    }
    rgb+=scatter(r,d,xi,f,shadow);
    float sun=reading[0];
    float radial=length(f.light.xyz-r);
    float2 inside=lensUV(uv,f);
    float2 pupil=float2(f.lx.w/(2*f.rt.w),-f.ly.w/(2*f.up.w));
    inside+=pupil/1.26;
    float2 wheel=float2(inside.x-.5,(inside.y-1.355)*.41667);
    float rho=length(wheel);
    float rim=(1-smoothstep(.249,.266,rho))*smoothstep(.194,.208,rho);
    // Transfer the moving leather grain within a fixed projected rim profile.
    float a=f.solar.w;
    float2 local=float2(wheel.x*cos(a)-wheel.y*sin(a),wheel.x*sin(a)+wheel.y*cos(a));
    float2 gripUV=local*float2(1,2.4)+float2(.5,1.355);
    float4 dashboard=cabin.sample(filt,inside,level(.43));
    float4 grip=cabin.sample(filt,gripUV,level(.43));
    float4 coarse=cabin.sample(filt,gripUV,level(2.56));
    dashboard.rgb*=1+clamp((grip.rgb-coarse.rgb)/max(coarse.rgb,.092),-.3,.4)*rim*.69*smoothstep(.85,1.f,grip.a);
    // Laminated windscreen. The top of the instrument cowling appears as a dim virtual image.
    float2 ghost=float2(.52+(inside.x-.5)*.86,1.527-inside.y*.926+.09*sq(inside.x-.41));
    float4 reflected=cabin.sample(filt,ghost,level(2.35));
    float3 glass=reflected.rgb*reflected.rgb*(.022+.058*sun)*smoothstep(.45,.7,inside.y);
    rgb=rgb*float3(.959,.99,.997)+glass;
    float alpha=saturate((dashboard.a-.01)*1.025);
    float3 trim=dashboard.rgb/max(.08f,dashboard.w);
    // Laminated glass has a second, dim offset image of the brightest lights.
    float2 ghostOffset=(uv-.5)*float2(.004,.012)+float2(.00067,.0023);
    float4 secondary=scene.sample(samp,uv+ghostOffset);
    if(secondary.a>0)rgb+=max(secondary.rgb-1.6f,0.f)*.00146;
    float3 leather=trim*trim;
    float warmth=saturate((trim.r-trim.b)*4);
    float3 surface=f.eye.xyz+rayV*mix(.84f,.55f,rim);
    float illum=lightAt(surface,float3(0,1,0),shadow,f,.025);
    float glare=mix(.19,1.f,illum);
    glare*=1-.64*smoothstep(.944,.999,inside.y);
    leather*=mix(.45+.55*glare,glare*1.38,warmth);
    leather+=float3(.0007,.0011,.0017)+float3(.0018,.0011,.0005)*glare;
    rgb=mix(rgb,leather,alpha);
    rgb+=warm*sun*(.061*exp(-radial*6.9)+.0012);
    float3 acc=f.sample.x==0?float3(0):sum.read(gid).rgb;
    sum.write(float4(acc+cleanHDR(rgb)/f.sample.y,1),gid);
}
