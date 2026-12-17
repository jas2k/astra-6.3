#pragma once
#include "pines.hpp"
#include "aspens.hpp"
#include <simd/simd.h>
#include <cstdio>
#include <map>
#include <string>
#include <utility>
namespace Pass {
using P = simd_float3;
using F = simd_float4;
using TreeMesh=Pines::Mesh;
using Vert=Pines::V;
using std::vector;
using std::max;
using std::min;
using std::abs;
constexpr float tau=6.28318530718f;
constexpr P Y={0,1,0},X={1,0,0},Z={0,0,1},one={1,1,1};
inline P unit(P d){return simd_normalize(d);}
inline P cross(P a,P b){return simd_cross(a,b);}
inline P horizontal(float a){return P{cosf(a),0,sinf(a)};}
inline float sat(float a){return std::clamp(a,0.f,1.f);}
inline float sm(float a,float b,float x){float v=sat((x-a)/(b-a));return v*v*(3-2*v);}
inline float sq(float x){return x*x;}
inline float mix(float a,float b,float f){return a+(b-a)*f;}
inline F f4(P p,float w){return F{p.x,p.y,p.z,w};}
inline uint32_t hash(uint32_t x){
    x ^= x>>16; x*=0x7feb352du; x^=x>>15; x*=0x846ca68bu; return x^(x>>16);
}
inline float value(int x,int y){return (hash(204001u*x+y*39517u)>>8)*0x1p-24f;}
struct Rng {
    uint32_t s;
    float operator()(float a=0,float b=1){return mix(a,b,(hash(s++)>>8)*0x1p-24f);}
    bool chance(float p){return (*this)()<p;}
    int pick(int n){return int((*this)()*n);}
};
inline float noise(float x,float y){
    int i=floorf(x),j=floorf(y);
    float s=sm(0,1,x-i),t=sm(0,1,y-j);
    return 2*mix(mix(value(i,j),value(i+1,j),s),mix(value(i,j+1),value(i+1,j+1),s),t)-1;
}
inline float fb(float x,float y){return noise(x,y)+.48f*noise(1+2.1f*x,2.1f*y)+.21f*noise(4.5f*x,4.5f*y);}
inline double speed(double t){return 14.0+1.15*sin(.255*t-.3)+.65*cos(.47*t+.9);}
inline double distance(double t){return 14*t+1.15/.255*(cos(-.3)-cos(.255*t-.3))+.65/.47*(sin(.47*t+.9)-sin(.9));}
inline float cx(float z){
    return 7.6f*sinf(z*.019f-.98f)+4.8f*sinf(z*.011f+.7f)+1.4f*sinf(z*.035f+1.52f);
}
inline float cy(float z){
    return 2.5f+1.07f*sinf(.015f*z+1.42f)+.53f*sinf(.032f*z+1.19f)+.18f*sinf(.054f*z-.72f);
}
inline float bank(float z){return .007f*sinf(.019f*z-.98f)+.005f*sinf(.035f*z+1.52f);}
inline float cdx(float z){return (cx(z+.5f)-cx(z-.5f));}
inline float lake(float z){
    return max(sm(93,143,z)*sm(241,204,z),sm(384,475,z)*sm(609,552,z));
}
inline float height(float d,float z) {
    float a=abs(d);
    float r=cy(z)+bank(z)*d-.010f*a;
    if(a<=3.35f)return r;
    float x=d+cx(z);
    float earth=.15f*fb(.48f*x,z*.38f)+.49f*fb(.13f*x,.119f*z)+1.5f*fb(.032f*x,z*.043f);
    float cut=(d<0?lake(z):0);
    float far=cy(z)-.17f+earth+.025f*a;
    if(d>0){
        far+=sm(5,16,a)*(1.2f+.94f*sinf(.057f*z)+1.35f*noise(x*.053f,z*.019f));
        far+=a*sm(15,76,a)*(.224f+.102f*fb(.012f*x,.007f*z));
    } else {
        far-=min(a*.09f,3.3f);
        far=max(far,.32f+.51f*earth+.006f*a);
        far=mix(far,-1.7f-.036f*a+earth*.68f,cut*sm(6,22,a));
        far=mix(far,4.f+earth*.56f+6.6f*fb(x*.008f,z*.008f),sm(145,289,a));
    }
    float ver=sm(3.35f,4.76f,a);
    r-=ver*(.145f+.042f*noise(.51f*x,.81f*z));
    r+=sm(3.48f,4.06f,a)*(.026f*fb(2*x,z*2));
    return mix(r,far,sm(4.45f,9.3f,a));
}
inline P ground(float d,float z){return P{cx(z)+d,height(d,z),z};}
constexpr float SUNAZ=-.432f;
constexpr float SUNEL=.092f;
inline P sun(){return unit(P{sinf(SUNAZ),tanf(SUNEL),cosf(SUNAZ)});}
struct Frame {
    F eye,rt,up,fw,light,lx,ly,screen,sample,head,solar;
};
inline float radical(int i,int base){
    float r=0, f=1;
    while(i>0){ f/=base; r+=f*(i%base); i/=base; }
    return r;
}
inline Frame camera(double t,int w,int h,int sample,int samples,int filmFrame){
    float z=distance(t),tm=t;
    float d=1.30f+.098f*sinf(.73f*tm)+.07f*cosf(.23f*tm);
    P eye=ground(d,z)+1.295f*Y;
    float steer=atanf(cdx(z+2.5f));
    float lean=(cdx(z+11)-cdx(z-6));
    float yaw=steer+lean*.145f+.0022f*sinf(tm*1.72f)+.0035f*sinf(.65f*tm);
    float pitch=atanf((cy(z+6)-cy(z-2))*.125f)+.024f+.0045f*sinf(.425f*tm+.3f);
    float roll=-bank(z)*.36f+lean*.135f+.0017f*cosf(.96f*tm);
    // Suspended eye and a matching wheelbase impulse response in audio.cpp.
    float bounce=.0027f*sinf(tm*10)+.0014f*sinf(tm*17.82f)+.0007f*sinf(tm*27.3f);
    float tilt=.00056f*sinf(tm*8.74f)+.00027f*sinf(tm*23.67f);
    const float seam[][2]={{3.84,.65},{10.17,.42},{12.60,.83},{20.53,.60},{29.22,1},{34.06,.45},{38.42,.63}};
    for(auto &a:seam)for(int axle=0;axle<2;axle++){
        float s=tm-a[0]-axle*2.71f/speed(a[0]);
        if(s>0&&s<1.6f){
            float j=a[1]*expf(-5.4f*s)*sinf(13.4f*s);
            bounce+=.007f*j;tilt+=.0015f*j*(axle?-1:1);
        }
    }
    float sway=.013f*sinf(1.7f*tm+.3f)+.09f*lean;
    eye.y+=bounce+.005f*sinf(1.95f*tm);
    eye.x+=sway;
    pitch+=tilt+.0011f*sinf(1.38f*tm);
    P f=unit(P{sinf(yaw),tanf(pitch),cosf(yaw)});
    P r=unit(cross(Y,f)),u=cross(f,r);
    r=r*cosf(roll)+u*sinf(roll);u=cross(f,r);
    float tanx=.913f,tany=tanx*h/w;
    P l=sun(),lx=unit(cross(Y,l)),ly=cross(l,lx);
    float sunU=.5f+.5f*simd_dot(l,r)/(simd_dot(l,f)*tanx);
    float sunV=.5f-.5f*simd_dot(l,u)/(simd_dot(l,f)*tany);
    float jx=samples==1?0:radical(sample+1,2)-.5f;
    float jy=samples==1?0:radical(sample+1,3)-.5f;
    // 22 m focal plane. Elliptical entrance pupil with a vertical major axis.
    float radius=samples==1?0:.0034f*sqrtf(radical(sample+1,7));
    float angle=tau*radical(sample+1,11);
    float ax=radius*cosf(angle),ay=radius*sinf(angle)*1.51f;
    eye+=r*ax+u*ay;
    jx-=ax*w/(44*tanx);jy+=ay*h/(44*tany);
    return {f4(eye,tm),f4(r,tanx),f4(u,tany),f4(f,roll),
            f4(l,0),f4(lx,ax),f4(ly,ay),F{float(w),float(h),jx,jy},
            F{float(sample),float(samples),float(filmFrame),radical(sample+1,5)},
            F{sway,bounce, yaw-steer,tilt},F{sunU,sunV,.0072f/(tanx*2*simd_dot(l,f)),lean*2.35f}};
}
struct Part : public TreeMesh {
    unsigned v(P p,P n,float u,float t,P c,int m){
        vertices.push_back({p.x,p.y,p.z,n.x,n.y,n.z,u,t,c.x,c.y,c.z,float(m)});
        return unsigned(vertices.size()-1);
    }
    void quad(int a,int b,int c,int d){indices.insert(indices.end(),{unsigned(a),unsigned(b),unsigned(c),unsigned(a),unsigned(c),unsigned(d)});}
    void panel(P base,P dx,P dy,P norm,P c,float u,float t,float u1,float t1,int mat,float shade=.52f){
        int i=v(base-dx,norm,u,t1,c*shade,mat);
        v(base+dx,norm,u1,t1,c*shade,mat);
        v(base+dx+dy,norm,u1,t,c,mat);
        v(base-dx+dy,norm,u,t,c,mat);quad(i,i+1,i+2,i+3);
    }
    void box(P p,P dx,P dy,P dz,P c,int mat){
        P axes[]={dx,dy,dz};
        for(int k=0;k<3;k++) for(float side:{-1.f,1.f}){
            P a=axes[(k+1)%3],b=axes[(k+2)%3],n=axes[k]*side;
            panel(p+n-b,a,b*2,unit(n),c,0,0,2*simd_length(a),2*simd_length(b),mat,1);
        }
    }
};
struct Instance { F shift,stretch,dye; };
struct Section {
    int first,count;
    float z0,z1,range;
};
struct Forest {
    int variant;
    Instance inst;
};
struct Range {int first,count;};
struct Scene {
    Part scene;
    Range trees[16];
    vector<Section> sections;
    vector<Forest> forest;
    int index(){return int(scene.indices.size());}
    void cut(int first,float z,float end,float range){
        if(index()!=first)sections.push_back({first,index()-first,z,end,range});
    }
    void road(float z0,int len) {
        vector<float> edges={-400,-315,-265,-216,-170,-134,-105,-85,-68,-54,-44,-35,-29,-24,-20,-17,-15,-13.5,-12,-11,-10,-9,-8,-7.3,-6.8,-6.3,-5.9,-5.5,-5.1,-4.8,-4.5,-4.25,-4,-3.78,-3.62,-3.47,-3.33,-3.1,-2.36,-1.4,-.64,0};
        for(int i=int(edges.size())-2;i>=0;i--)if(edges[i]>=-216) edges.push_back(-edges[i]);
        int start=index(),stride=edges.size();
        for(int j=0;j<=2*len;j++)for(int i=0;i<stride;i++){
            float z=z0+j*.5f,d=edges[i],e=abs(d)<6?.145f:.44f;
            P p=ground(d,z);
            P n=unit(cross(ground(d,z+e)-ground(d,z-e),ground(d+e,z)-ground(d-e,z)));
            int k=scene.v(p,n,d,z,one,3);
            if(i&&j)scene.quad(k-stride-1,k-stride,k,k-1);
        }
        scene.panel(P{-160,-.7f,z0},X*265.f,Z*len,Y,one,0,0,1,1,4,1);
        cut(start,z0,z0+len,1500);
    }
    #include "details.hpp"
    void rock(P p,float size,Rng& rng,int sides=7){
        if(size>.46f){
            granite(p,size,rng.s,sides);
            // Preserve the deterministic spacing of surrounding vegetation.
            rng.s+=7u+unsigned(sides)*16u;
            return;
        }
        float a=rng(0,tau),sx=size*rng(.74f,1.3f),sz=size*rng(.65f,1.2f),sy=size*rng(.38f,1.f);
        P c=P{.94f,.99f,1.03f}*rng(.63f,1.45f);
        P t=horizontal(a),b=cross(t,Y);
        P off=t*rng(-.36f,.42f)+b*rng(-.35f,.35f);
        float radii[]={.75f,1,.72f,.28f},h[]={-.55f,.08f,.67f,.85f};
        for(int j=0;j<4;j++)for(int i=0;i<sides;i++){
            float r=radii[j]*rng(.76f,1.18f);
            float phi=(i+rng(-.2f,.2f))*tau/sides;
            P radial=t*cosf(phi)+b*sinf(phi);
            P w=(t*cosf(phi)*sx+b*sinf(phi)*sz)*r+Y*sy*(h[j]+rng(-.15f,.14f))+off*(sy*h[j]);
            P n=unit(radial*r+Y*(h[j]+rng(-.16f,.2f)));
            int k=scene.v(p+w,n,w.x,w.z,c*(.44f+.26f*j),8);
            int l=(i?k-1:k+sides-1);
            if(j)scene.quad(l-sides,k-sides,k,l);
        }
        unsigned k=unsigned(scene.vertices.size())-sides;
        for(int i=2;i<sides;i++)scene.indices.insert(scene.indices.end(),{k,k+i-1,k+i});
    }
    void scrub(P p,int n,float h,float w,Rng& rng){
        // Pixel bounds measured on the six photographic swatches.
        static const int rect[][4]={{0,98,405,565},{414,0,806,564},{815,64,1254,563},
                                    {8,584,353,1195},{371,603,702,1196},{712,762,1254,1192}};
        auto a=rect[n];float ang=rng(-1.26f,1.26f);
        P c=P{rng(.82f,1.07f),rng(.85f,1.08f),rng(.76f,1.07f)}*rng(.51f,.98f);
        for(int i=0;i<3;i++){
            P t=horizontal(ang+i*(tau/6)+rng(-.22f,.22f));
            P nrm=cross(t,Y);
            float u=(a[0]+1)/1254.f, v=(a[2]-1)/1254.f;
            if(rng.chance(.5f))std::swap(u,v);
            scene.panel(p-Y*(.11f*h),t*(w*.5f),Y*h*rng(.89f,1.1f)+nrm*h*rng(-.32f,.32f),unit(Y*.82f+nrm),
                        c,u,a[1]/1254.f,v,a[3]/1254.f,5,.24f);
        }
    }
    void cutout(P p,bool golden,float h,Rng& rng,int planes=2){
        static const float aspen[][4]={{.001f,0,.309f,.164f},{.314f,0,.635f,.445f},{.639f,0,1,.806f}};
        static const float fir[][4]={{0,0,.268f,.136f},{.271f,0,.492f,.37f},{.493f,0,.754f,.597f},{.758f,.237f,1,.884f}};
        int n=rng.pick(golden?3:4);
        const float* a=golden?aspen[n]:fir[n];
        float ratio=golden?1.33f:1.074f;
        float w=h*ratio*rng(.86f,1.15f)/(1-a[1]);
        P c=golden?P{.79f,rng(.64f,.87f),.61f}:P{.86f,.93f,1.03f};
        c*=rng(.68f,1.04f);
        float angle=rng(-.53f,.53f);
        for(int i=0;i<planes;i++){
            P t=horizontal(angle+i*tau/4);
            P r=cross(t,Y);
            if(rng.chance(.5f))t=-t;
            float mid=(a[0]+a[2])*.5f;
            P anchor=p+t*((mid-a[3])*w);
            scene.panel(anchor-Y*.21f,t*(w*(a[2]-a[0])*.5f),Y*h,unit(Y*.36f+r),c,a[0],a[1],a[2],.999f,golden?6:7,.58f);
        }
    }
    void grove(int z0,int len){
        int start=index();
        Rng rng{uint32_t(z0)*710021u+1112u};
        for(float side:{-1.f,1.f}){
            for(float q=z0;q<z0+len;q+=.85f){
                float z=q+rng(-.4,.4);
                float open=side<0?lake(z):max(sm(55,94,z)*sm(189,144,z),sm(354,390,z)*sm(550,442,z));
                if(!rng.chance((.133f+.047f*noise(z*.019f,side*3))*(1-.82f*open)))continue;
                float d=side*rng(5.85f,12);
                P p=ground(d,z);
                int type=rng.pick(6);
                if(type==3&&abs(d)<8)type=2;
                float s=rng(.71f,1.11f),theta=rng(0,tau);
                forest.push_back({type,{f4(p,s),F{cosf(theta),sinf(theta),rng(.78f,1.26f),rng(.88f,1.17f)},
                             F{rng(.73f,1.1f),rng(.81f,1.1f),rng(.84f,1.12f),0}}});
                if(rng.chance(.66f))scrub(p+.7f*X,rng.pick(3),rng(.56f,1.24f),1.8f,rng);
            }
            for(int i=0;i<len*3;i++){
                float z=z0+rng(0,len),a=rng(11,54),d=a*side;
                P p=ground(d,z);
                if(p.y<-.9f||(side<0&&rng.chance(.92f*lake(z))))continue;
                float density=noise(p.x*.035f,p.z*.035f+.32f);
                if(side>0&&value(int(z*4),112)<.81f*max(sm(82,104,z)*sm(216,160,z),sm(375,411,z)*sm(581,493,z)))continue;
                if(!rng.chance(.158f+.126f*density))continue;
                if(p.y<-.41f)continue;
                if(noise(p.z*.029f,p.x*.032f)>.419f){
                    int n=1+rng.pick(4);
                    for(int j=0;j<n;j++){
                        P pt=ground(d+rng(-3,3),z+rng(-4.3f,4.3f));
                        cutout(pt,true,rng(6.7f,12.2f),rng);
                    }
                } else if(a<33.f||rng.chance(.12f)){
                    float s=rng(.36f,1.11f),theta=rng(0,tau);
                    forest.push_back({rng.pick(6)+6,{f4(p,s),F{cosf(theta),sinf(theta),rng(.83f,1.24f),rng(.89f,1.15f)},
                                     F{rng(.72f,1.11f),rng(.83f,1.07f),rng(.86f,1.14f),0}}});
                } else cutout(p,false,rng(5,18),rng);
            }
            for(int i=0;i<len*6;i++){
                float z=z0+rng(0,len),d=side*rng(47,side<0?338:162);
                P p=ground(d,z);
                if(p.y>-.6f&&rng.chance(.58f+.51f*noise(.028f*p.x,.024f*p.z))){
                    cutout(p,false,rng(6.3f,19.5f),rng,1);
                }
            }
        }
        cut(start,z0-8,z0+len+8,920);
    }
    void verge(int z0,int len){
        Rng rng{uint32_t(z0)*41172u+8861u};
        int start=index();
        for(float side:{-1.f,1.f}){
            for(int i=0;i<len*3;i++){
                float z=z0+rng(0,len), a=rng(5.1f,19.f);
                P p=ground(side*a,z);
                if(p.y<-.72f)continue;
                float clump=fb(p.x*.22f,z*.13f);
                if(clump<-.11f)continue;
                int n=rng.chance(.39f)?5:(rng.chance(.6f)?2:rng.pick(2));
                float h=rng(.27f,1.2f)*(.75f+.47f*clump);
                scrub(p,n,h,h*rng(1.12f,2.5f),rng);
                if(rng.chance(.26f))rock(p,rng(.22f,1.1f),rng);
            }
            for(int i=0;i<len*2;i++){
                float z=z0+rng(0,len),a=rng(3.71f,7.f);
                float rad=rng(.032f,.13f)*mix(1,5,sm(4.6f,6.f,a));
                rock(ground(a*side,z),rad,rng,5);
            }
            if(side>0)for(int i=0;i<len/2;i++){
                float z=z0+rng(0,len);
                if(noise(5,z*.034f)>.22f)rock(ground(rng(8.15f,14.f),z),rng(.73f,3.8f),rng,9);
            }
        }
        cut(start,z0-5,z0+len+5,245);
        start=index();
        for(float side:{-1.f,1.f}){
            for(int i=0;i<len*12;i++){
                float z=z0+rng(0,len),a=rng(4.15f,11.4f);
                P p=ground(a*side,z);
                float h=rng(.13f,.61f)*sm(3.85f,5.1f,a)*(.86f+.23f*fb(a*.65f,z*.52f));
                if(h>.06f)scrub(p,rng.chance(.7f)?3:4,h,h*rng(.75f,1.7f),rng);
            }
            for(int i=0;i<len*18;i++){
                float d=rng(3.84f,6.83f)*side,z=z0+rng(0,len);
                float scale=sm(3.75f,4.6f,abs(d));
                if(scale<.12f)continue;
                float high=rng(.11f,.48f)*scale;
                P col=P{.39f,.277f,.115f}*rng(.48f,1.35f);
                for(int j=0;j<6;j++){
                    P p=ground(d+rng(-.14f,.14f),z+rng(-.15f,.15f))-Y*.025f;
                    P tangent=horizontal(rng(0,tau));
                    P n=cross(tangent,Y);
                    P top=p+(Y+n*rng(-.68f,.89f)+tangent*rng(-.34f,.34f))*high*rng(.49f,1.23f);
                    float w=rng(.003f,.014f);
                    int k=scene.v(p-tangent*w,n,0,0,col*.26f,9);
                    scene.v(p+tangent*w,n,1,0,col*.26f,9);scene.v(top,n,.5f,1,col,9);
                    scene.indices.insert(scene.indices.end(),{unsigned(k),unsigned(k+1),unsigned(k+2)});
                }
            }
        }
        cut(start,z0-1,z0+len+1,112);
    }
    void hillside(int z0,int len){
        int start=index();
        Rng rng{uint32_t(z0)*7163u+5926u};
        // Dense, irregular belts along the far bank and relief on the uphill side.
        for(int i=0;i<len*20;i++){
            float z=z0+rng(0,len),d=-rng(16,246);
            P p=ground(d,z);
            if(p.y<-.65f||d>-52.f)continue;
            float tall=fb(p.x*.041f,z*.032f);
            if(rng.chance(.72f+.42f*tall))cutout(p,false,rng(3.9f,12.f)*(1+.3f*tall),rng,1);
        }
        cut(start,z0-5,z0+len+5,810);
        start=index();
        for(int i=0;i<len*32;i++){
            float z=z0+rng(0,len),d=rng(6.1f,47);
            P p=ground(d,z);
            float k=fb(p.x*.25f,z*.16f);
            float h=rng(.31f,1.37f)*(1.08f+.67f*k);
            if(h>.08f)scrub(p,k>.26f?5:2,h,h*rng(1.2f,2.1f),rng);
        }
        for(int i=0;i<len*21;i++){
            float z=z0+rng(0,len),d=rng(4.09f,10.8f)*(rng.chance(.49)?1:-1);
            P p=ground(d,z);
            float k=fb(p.x*.27f,z*.21f);
            float h=rng(.18f,.54f)*(.85f+.37f*k)*sm(3.87,4.58,abs(d));
            if(h>.1f)scrub(p,rng.chance(.43f)?3:4,h,h*rng(1,2.4f),rng);
        }
        cut(start,z0-4,z0+len+4,143);
    }
    void markers(){
        int start=index();
        for(float z=1.6f;z<760;z+=10.7f){
            P p=ground(0,z);
            P right=unit(X-Z*cdx(z)),along=cross(right,Y);
            scene.box(p+Y*.006f,right*.037f,Y*.011f,along*.059f,P{.19f,.15f,.082f},10);
            scene.box(p+Y*.0175f-along*.041f,right*.033f,Y*.0075f,along*.015f,P{.96f,.55f,.08f},11);
        }
        // Rough-sawn roadside timber delineators with small retroreflective inserts.
        Rng rng{88921};
        for(float side:{-1.f,1.f})for(float z=21;z<820;z+=37.2f){
            P a=unit(X-Z*cdx(z)),b=cross(a,Y);
            P p=ground(side*rng(4.27f,4.55f),z);
            P v=unit(Y+a*rng(-.024f,.024f));
            scene.box(p+v*.345f,a*.056f,v*.519f,b*.049f,P{.24f,.181f,.129f},12);
            scene.box(p+v*.714f,a*.058f,v*.095f,b*.051f,P{.03f,.032f,.033f},10);
            scene.box(p+v*.723f-b*.053f,a*.038f,v*.059f,b*.005f,side>0?P{.87f,.82f,.72f}:P{.91f,.38f,.085f},11);
        }
        cut(start,-1,860,1024);
    }
    void make(){
        scene.vertices.reserve(2400000); scene.indices.reserve(4600000);
        for(int i=-24;i<960;i+=24)road(i,24);
        markers();migration();
        for(int i=-24;i<816;i+=24){grove(i,24);if(i<768){verge(i,24);hillside(i,24);litter(i,24);}}
        // Individually placed aspen stands at sunny breaks in the rock and water's edge.
        Rng groveRng{1548961};
        const int clusters[][3]={{-9,28,2},{11,45,4},{-13,83,3},{23,114,4},{9,147,2},{10,197,3},{-10,252,4},{14,278,3},
                                 {-7,306,2},{10,325,4},{-12,348,2},{14,375,5},{10,411,3},{-8,456,2},{16,480,3},{12,528,5},
                                 {-10,566,2},{8,593,4},{-17,609,3},{16,637,4},{-10,684,3}};
        for(auto& loc:clusters)for(int j=0;j<loc[2];j++){
            float z=loc[1]+(j-1)*2.34f+groveRng(-1.2f,1.2f);
            float a=loc[0]+groveRng(-2.44f,2.44f);
            P p=ground(a,z);
            if(p.y<-.7f||abs(a)<5.4f) continue;
            bool free=true;
            for(auto& other:forest)if(simd_length(other.inst.shift.xyz-p)<1.02f)free=false;
            if(!free)continue;
            float theta=groveRng(0,tau);
            forest.push_back({12+groveRng.pick(4),{f4(p,groveRng(.79f,1.14f)),F{cosf(theta),sinf(theta),groveRng(.79f,1.23f),groveRng(.91f,1.07f)},
                F{groveRng(.75f,1.07f),groveRng(.69f,1.10f),groveRng(.84f,1.2f),0}}});
        }
        for(int v=0;v<16;v++){
            auto m=v<12?Pines::generate(v%6,v/6):Aspens::generate(v-12);
            int off=int(scene.vertices.size());
            trees[v]={index(),int(m.indices.size())};
            scene.vertices.insert(scene.vertices.end(),m.vertices.begin(),m.vertices.end());
            for(auto k:m.indices)scene.indices.push_back(off+k);
        }
    }
};
}
