#pragma once
// Scots / lodgepole pines in metre-scale coordinates. Vertex colours are
// linear reflectance factors for the bark and pine needle textures.
#include <cstdint>
#include <vector>
#include <utility>
#include <cmath>
#include <algorithm>

namespace Pines {
struct V { float x,y,z,nx,ny,nz,u,v,r,g,b,mat; };
struct Mesh { std::vector<V> vertices; std::vector<uint32_t> indices; };

namespace detail {
constexpr float turn = 6.28318530718f;
struct P {
    float x,y,z;
    P operator+(P b) const {return {x+b.x,y+b.y,z+b.z};}
    P operator-(P b) const {return {x-b.x,y-b.y,z-b.z};}
    P operator*(float s) const {return {x*s,y*s,z*s};}
    P operator*(P b) const {return {x*b.x,y*b.y,z*b.z};}
};
constexpr P Y{0,1,0};
constexpr P white{1,1,1};
inline float dot(P a,P b){return a.x*b.x+a.y*b.y+a.z*b.z;}
inline P cross(P a,P b){return {a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x};}
inline float len(P a){return std::sqrt(dot(a,a));}
inline P unit(P a){return a*(1.f/std::max(1e-8f,len(a)));}
inline P reject(P a,P axis){return a-axis*dot(a,axis);}
inline P dir(float angle){return {std::cos(angle),0,std::sin(angle)};}
inline float sat(float x){return std::clamp(x,0.f,1.f);}
inline float smooth(float x){x=sat(x);return x*x*(3-2*x);}
inline P lerp(P a,P b,float x){return a+(b-a)*x;}
struct Random {
    uint32_t s;
    uint32_t next(){ s^=s<<13; s^=s>>17; s^=s<<5; return s; }
    float pick(float lo=0,float hi=1){return lo+(hi-lo)*float(next()>>8)*(1.f/16777216.f);}
    bool maybe(float p){return pick()<p;}
};

// Silvicultural differences: crown base, crown radius, taper near the top,
// height between branch whorls, lateral branch survival, and exposure to wind.
struct Form {
    float height, radius, crownBase, spread, taper, spacing, survival, raise, lean, bend;
    int whorl;
};
static constexpr Form forms[]={
    {23.7f,.214f,.616f,3.37f,.55f,.52f,.73f,.13f,.64f,.30f,5}, // light, open crown
    {21.0f,.284f,.404f,3.85f,.72f,.63f,.78f,.04f,.59f,.24f,5}, // broad, old
    {24.6f,.179f,.504f,2.38f,.84f,.47f,.84f,.14f,.43f,.15f,5}, // forest-grown
    {14.5f,.172f,.089f,2.54f,.98f,.54f,.93f,-.08f,.23f,.08f,5}, // young and dense
    {19.4f,.324f,.521f,4.02f,.44f,.56f,.76f,.22f,1.39f,.55f,5}, // crooked survivor
    {17.1f,.165f,.222f,2.40f,.87f,.52f,.72f,.05f,.91f,.26f,5}  // narrow, wind-pruned
};
struct Node {P p; float r; P col;};
struct Tree {
    Mesh output;
    int variant;
    bool near;
    Form f;
    Random rng;
    float phase;
    P axis, side;
    Tree(int model,int lod):variant(model),near(lod==0),f(forms[model]),rng{15583u+uint32_t(model)*238841u}{
        phase=rng.pick(0,turn);
        axis=dir(phase); side=cross(axis,Y);
        output.vertices.reserve(near?32000:4800);
        output.indices.reserve(near?105000:10800);
    }
    void add(P p,P n,float u,float v,P c,float mat=1){
        output.vertices.push_back({p.x,p.y,p.z,n.x,n.y,n.z,u,v,c.x,c.y,c.z,mat});
    }
    void quad(uint32_t a,uint32_t b,uint32_t c,uint32_t d){
        output.indices.insert(output.indices.end(),{a,b,c,a,c,d});
    }
    uint32_t base() const {return uint32_t(output.vertices.size());}
    // Parallel-transport the cross-section down the centreline. The irregular
    // fluting in the first few metres merges into the spreading buttress roots.
    void wood(const Node* c,int count,int sides,float uv0=0,bool bole=false){
        float v=uv0;
        P t=unit(c[1].p-c[0].p);
        P e=std::abs(t.y)>.96f ? axis : cross(t,Y);
        for(int i=0;i<count;++i){
            if(i) v+=len(c[i].p-c[i-1].p);
            int i0=std::max(0,i-1), i1=std::min(count-1,i+1);
            t=unit(c[i1].p-c[i0].p);
            e=unit(reject(e,t)); P b=cross(t,e);
            float slope=std::clamp((c[i0].r-c[i1].r)/std::max(.0001f,len(c[i1].p-c[i0].p)),-.5f,.5f);
            auto idx=base();
            for(int j=0;j<=sides;++j){
                float u=float(j)/sides, a=u*turn;
                P radial=e*std::cos(a)+b*std::sin(a);
                float r=c[i].r, light=1;
                if(bole){
                    float y=std::max(0.f,c[i].p.y);
                    float flute=std::sin(5*a+phase+.38f*y)+.55f*std::sin(8*a+.15f*y);
                    r*=1+(.016f+.105f*std::exp(-2.2f*y))*flute+.032f*std::cos(3*a+.65f*y);
                    light+=flute*(.053f+.17f*std::exp(-1.7f*y));
                }
                add(c[i].p+radial*r,unit(radial+t*slope),u,v,c[i].col*light);
                if(i && j){
                    uint32_t q=idx+j, p=q-sides-1;
                    quad(p-1,p,q,q-1);
                }
            }
        }
    }
    // Thin secondary twigs and distant branches have a single ribbon,
    // approximately vertical for a good silhouette from the road.
    void sliver(P a,P b,float r,float s,P tint){
        P t=unit(b-a), e=unit(reject(std::abs(t.y)<.96f?Y:side,t));
        P n=unit(cross(e,t));
        auto k=base();
        add(a-e*r,n,0,0,tint*.75f); add(a+e*r,n,.5f,0,tint*.75f);
        add(b+e*s,n,.5f,len(a-b),tint); add(b-e*s,n,0,len(a-b),tint);
        quad(k,k+1,k+2,k+3);
    }
    P trunk(float h) const {
        float t=sat(h/f.height);
        float b=f.bend*smooth(.25f+h*.14f);
        return Y*h + axis*(f.lean*t*t + b*(.85f*std::sin(h*.41f) + .1f*std::sin(h*1.61f)))
             + side*(b*(.55f*std::sin(h*.61f)+.13f*std::sin(h*1.32f)));
    }
    float radius(float h) const{
        float t=sat(h/f.height);
        return .011f+f.radius*std::pow(1-t,.72f)*
            (1+.028f*std::sin(h*2.7f+phase)+.68f*std::exp(-2.52f*std::max(0.f,h)));
    }
    P bark(float h) const {
        P copper={1.43f,1.06f,.89f}, dark={.84f,.83f,.84f};
        if(variant==2||variant==3) copper={1.15f,1.04f,.99f};
        return lerp(dark,copper,smooth(2*(h/f.height-.20f)))*(.47f+.53f*smooth((h+.08f)*1.21f));
    }
    void bole(){
        std::vector<Node> path;
        for(float h:{-.74f,-.04f,.11f,.27f,.58f,1.1f})
            if(near||h<0||h>.4f)path.push_back({trunk(h),radius(h),bark(h)});
        int count=int(f.height*(near?2.36f:1.04f));
        for(int j=1;j<=count;++j){
            float h=1.1f+(f.height-1.1f)*float(j)/count;
            path.push_back({trunk(h),radius(h),bark(h)});
        }
        wood(path.data(),int(path.size()),near?16:6,phase,true);
        if(!near)return;
        // A separate RNG prevents detail changes from altering the tree's form.
        Random q{rng.s^0x924ad26bu};
        for(int i=0;i<8;i++){
            P d=dir(i*turn/8+phase+q.pick(-.21f,.21f)), w=cross(d,Y);
            float L=f.radius*q.pick(3,7), r=f.radius*q.pick(.22f,.61f);
            Node root[6];
            for(int j=0;j<6;++j){
                float t=j*.20f;
                P p=d*(f.radius*.46f+L*t)+w*(q.pick(-.11f,.11f)*L*t)
                        +Y*(r*(2.1f*std::exp(-9*t)-.28f)-.36f*t*t);
                root[j]={p,r*(1.15f-t),white*q.pick(.45f,.68f)};
            }
            wood(root,6,6,q.pick());
        }
    }

    // One spray of independent needles coming out of a woody stem. The UV
    // origins differ between the four photographs and are registered to the
    // stem position, so even sparse branch ends stay attached to their limb.
    void spray(P p,P forward,float roll,float size,float width,float value,int id,bool mirror,P hue){
        constexpr float offsets[4]={.48f,.466f,.503f,.418f};
        P d=unit(forward);
        P e=std::abs(d.y)>.96f?unit(cross(d,side)):unit(cross(d,Y));
        P w=e*std::cos(roll)+cross(d,e)*std::sin(roll);
        if(mirror)w=w*(-1.f);
        float a=offsets[id];
        float us=.5f*(id%2), vs=.5f*(id/2);
        P n=unit(cross(w,d));
        if(n.y<0)n=n*(-1.f);
        // Wrapped normals approximate the rounded tufts of needles, reducing
        // lighting discontinuities between overlapping individual sprays.
        auto k=base();
        for(int j=0;j<2;++j){
            for(int i=0;i<2;++i){
                float x=(i-a)*width;
                P v=p+(w*x+d*(j-.022f))*size;
                P on=unit(n*.55f+Y*.50f+w*(x*1.1f)+d*(j*.86f-.23f));
                add(v,on,us+.004f+.492f*i,vs+.494f-.490f*j,hue*(value*(.65f+.45f*j)),2);
            }
        }
        quad(k,k+1,k+3,k+2);
    }
    // One lateral shoot with a woody centre, two smaller forks and a tuft.
    // The distant LOD keeps the same leader, direction and colour.
    void shoot(Random& q,P p,P direction,float size,float light,float density,bool sparse){
        int tile=int(q.pick(0,4)); if(sparse)tile=q.maybe(.75f)?1:3;
        float roll=q.pick(-1.14f,1.14f),width=q.pick(.72f,1.02f);
        P d=unit(direction),w=unit(cross(d,Y));
        P colour=lerp({.70f,.89f,1.05f},{1.09f,1.f,.82f},q.pick());
        float value=q.pick(.74f,1.14f)*light;
        bool flip=q.maybe(.5f);
        P n=p+d*(size*.34f)-Y*(size*.034f)+w*q.pick(-.056f*size,.056f*size);
        P end=p+d*(size*.57f)+Y*(size*.028f);
        P tint={.72f,.66f,.59f};
        if(near){
            Node c[3]={{p,.014f*size,tint*light},{n,.008f*size,tint*light},{end,.003f*size,tint*light}};
            wood(c,3,3);
            spray(n,unit(end-n),roll,size*.76f,width,value,tile,flip,colour);
        } else {
            spray(p,d,roll,size*1.12f,width*.97f,value,tile,flip,colour);
        }
        for(int j=0;j<2;++j){
            float sign=j==0?1:-1;
            float t=q.pick(.34f,.78f);
            P start=lerp(p,n,t);
            float length=q.pick(.54f,.81f)*size;
            float bend=q.pick(.46f,1.15f)*sign;
            P way=unit(d+w*bend+Y*q.pick(-.19f,.44f));
            float tilt=roll+q.pick(.53f,1.56f)*sign;
            float v=q.pick(.75f,1.11f)*value;
            bool grow=q.maybe((sparse?.51f:.94f)*density);
            int kind=int(q.pick(0,4));
            if(grow && near){
                sliver(start,start+way*(length*.42f),size*.007f,size*.002f,tint*light);
                spray(start,way,tilt,length,width*.92f,v,kind,!flip,colour);
            } else if(!near && grow && j==0 && kind==2) {
                spray(p,way,tilt,length*1.29f,width,v,kind,!flip,colour);
            }
        }
    }

    // Lower boughs are bent by their weight; at the tips, new growth turns
    // back upwards. The asymmetric forks leave gaps in the canopy for light.
    void bough(Random q,float h,float a,float L,float t){
        P d=dir(a), w=cross(d,Y), root=trunk(h);
        float slope=f.raise+q.pick(-.25f,.19f)+.75f*t*t;
        float curve=q.pick(.18f,.59f);
        float bend=q.pick(-.24f,.24f);
        float jag=q.pick(-.06f,.06f);
        float light=q.pick(.76f,1.15f)*(.66f+.34f*t);
        float r0=std::min(radius(h)*.59f,q.pick(.012f,.026f)*L+.006f);
        P barkCol=bark(h)*P{.79f,.76f,.70f};
        constexpr int N=6;
        Node arm[N+1];
        for(int j=0;j<=N;++j){
            float s=float(j)/N;
            P path=root+Lvec(d,w,s,bend,jag,slope,curve)*L;
            float thick=r0*(.06f+std::pow(1-s,.83f))*(j==0?1.26f:1.f);
            arm[j]={path,thick,barkCol*(j==0?.58f:.84f)};
        }
        if(near)wood(arm,N+1,5,a);
        else for(int j=0;j<6;j+=2){
            sliver(arm[j].p,arm[j+2].p,arm[j].r*1.15f,arm[j+2].r*1.15f,arm[j].col);
        }
        bool sparse=q.maybe(.15f+(1-t)*.13f);
        float scale=std::min(1.40f,.41f+.3f*L);
        for(int j=1;j<N;++j){
            float s=float(j)/N;
            for(float sign:{-1.f,1.f}){
                if(q.maybe((j==1?.68f:.13f)+(sparse?.18f:0.f))) continue;
                float z=q.pick(.05f,.68f);
                P p=lerp(arm[j].p,arm[j+1].p,z);
                P fwd=unit(arm[j+1].p-arm[j].p);
                P way=fwd*q.pick(.34f,.96f)+w*(sign*q.pick(.63f,1.11f))+Y*q.pick(-.13f,.51f);
                float size=q.pick(.72f,1.24f)*scale*(1.18f-.36f*s);
                shoot(q,p,way,size,light*(.63f+.37f*s),.93f,sparse);
            }
        }
        P way=unit(arm[N].p-arm[N-1].p)+Y*.20f;
        shoot(q,arm[N-1].p,way,scale*1.07f,light,1.04f,sparse);
        if(near && !sparse){
            shoot(q,arm[N].p,way+Y*.38f+w*.23f,scale*.54f,light,1.f,true);
        }
    }
    static P Lvec(P d,P w,float s,float bend,float jag,float slope,float curve){
        return d*s+w*(bend*s*(1-s)*4+jag*std::sin(10*s))
               +Y*(s*(slope+curve*(s-.85f))+jag*.48f*std::sin(13*s));
    }

    // Raised lips of old branch wounds at the base of a broken limb. The
    // narrow, shaded crevice inside the rim remains when the twig is gone.
    void collar(P at,P n,float radius,P colour,float phase){
        auto w=cross(n,Y);
        constexpr int edges=8;
        constexpr float depth[5]={-.99f,.27f,.58f,.39f,.27f};
        constexpr float width[5]={2.29f,1.54f,1.03f,.64f,.03f};
        constexpr float ao[5]={.87f,.88f,1.04f,.46f,.58f};
        for(int k=0;k<5;++k){
            auto ix=base();
            for(int j=0;j<=edges;++j){
                float a=j*turn/edges, x=std::cos(a), y=std::sin(a);
                float ripple=1+.1f*std::sin(phase+a*3);
                P off=w*x+Y*(y*1.35f-.19f*x*x);
                P p=at+(n*depth[k]+off*(width[k]*ripple))*radius;
                P normal=unit(n+off*(k<2?.65f:k==2?.18f:-.64f));
                add(p,normal,.4f+x*.1f*width[k],at.y+y*radius*width[k],colour*ao[k]);
                if(k&&j){
                    uint32_t a=ix+j, b=a-edges-1;
                    quad(b-1,b,a,a-1);
                }
            }
        }
    }

    void snag(Random q,float h,float a,float L){
        P d=dir(a), w=cross(d,Y), root=trunk(h);
        float slope=q.pick(-.61f,.48f);
        float r=std::min(radius(h)*.48f,q.pick(.016f,.038f)+.016f*L);
        P tint=P{.90f,.83f,.74f}*q.pick(.68f,1.15f);
        Node limb[5]; int n=L>.42f?4:2;
        for(int i=0;i<=n;++i){
            float t=float(i)/n;
            P p=root+(d*t+w*(q.pick(-.076f,.076f)*t)+Y*(t*slope+.24f*t*(t-.5f)))*L;
            limb[i]={p,r*((i?1.f:1.31f)-t*(L>.42f?.91f:.46f)),tint*(.62f+.38f*t)};
        }
        if(!near){
            if(L>.46f){
                sliver(root,limb[2].p,r,limb[2].r,tint);
                sliver(limb[2].p,limb[n].p,limb[2].r,.005f,tint);
            }
            return;
        }
        if(h<6.2f){
            float s=radius(h)/std::max(L,.001f);
            int i=std::min(n-1,int(n*s));
            P foot=lerp(limb[i].p,limb[i+1].p,n*s-i);
            collar(foot,d,r*.91f,bark(h),a);
        }
        wood(limb,n+1,n==2?6:4,a);
        if(n==2){
            // Weathered end grain on the short branch stubs.
            uint32_t k=base();
            P end=unit(limb[n].p-limb[n-1].p);
            add(limb[n].p+end*(.14f*limb[n].r),end,.5f,.5f,tint*1.17f);
            for(uint32_t j=k-7;j<k-1;++j)
                output.indices.insert(output.indices.end(),{j,j+1,k});
            return;
        }
        for(int i=1;i<4;i++){
            for(float sign:{-1.f,1.f}){
                if(q.maybe(.34f))continue;
                P start=limb[i].p;
                P v=(d*q.pick(.1f,.76f)+w*sign+Y*q.pick(-.83f,.59f))*(L*q.pick(.09f,.33f));
                P mid=start+v*.49f+Y*(q.pick(-.15f,.14f)*L*.25f);
                Node twig[3]={{start,.012f,tint*.79f},{mid,.007f,tint},{start+v,.002f,tint}};
                wood(twig,3,3,a);
                sliver(mid,mid+v*.28f+d*.13f,.004f,.001f,tint);
            }
        }
    }

    void grow(){
        bole();
        float baseH=f.height*f.crownBase;
        float a=rng.pick(0,turn);
        // Dead whorls persist beneath the light line, but only old scars
        // and snapped stubs survive close to the ground.
        if(near){
            Random scars{rng.s^0x9f4e378bu};
            for(float h=.64f; h<std::min(5.5f,baseH); h+=scars.pick(.46f,.89f)){
                P d=dir(scars.pick(0,turn));
                float sz=scars.pick(.014f,.029f);
                collar(trunk(h)+d*radius(h),d,sz,bark(h),h*7.f);
            }
        }
        for(float h=1.02f;h<baseH+1.6f;h+=rng.pick(.39f,.77f)){
            a+=rng.pick(1.81f,2.93f);
            float t=sat(h/baseH);
            for(int i=0;i<5;i++){
                if(!rng.maybe(.25f+.57f*t*t)) continue;
                float angle=a+i*turn/5+rng.pick(-.46f,.46f);
                float y=h+rng.pick(-.14f,.15f);
                float L=radius(y)*rng.pick(1.12f,2.31f);
                if(rng.maybe(t*t*.74f)) L+=f.spread*rng.pick(.09f,.79f)*t;
                snag({rng.next()},y,angle,L);
            }
        }
        for(float h=baseH;h<f.height-.17f;){
            a+=rng.pick(1.71f,2.98f);
            float t=(h-baseH)/(f.height-baseH);
            int count=f.whorl-(rng.maybe(.44f)?1:0);
            for(int i=0;i<count;++i){
                float az=a+turn*i/count+rng.pick(-.24f,.24f);
                float y=h+rng.pick(-.10f,.11f);
                float exposure=std::sin(az-phase+t*3.1f);
                float breadth=std::pow(1.f-t,f.taper)*(.69f+.33f*smooth(4*t));
                float L=f.spread*breadth*(1+.14f*exposure)*rng.pick(.66f,1.15f);
                if(!rng.maybe(f.survival+.13f*exposure)){
                    if(t<.55f && rng.maybe(.57f)){
                        Random dead{rng.next()};
                        snag(dead,y,az,L*rng.pick(.46f,.92f));
                    }
                    continue;
                }
                bough({rng.next()},y,az,std::max(.12f,L),t);
            }
            h+=rng.pick(.68f,1.33f)*f.spacing;
        }
        for(int i=0;i<5;++i){
            P p=trunk(f.height-.38f);
            P d=dir(a+i*turn/5)*.49f+Y;
            float size=rng.pick(.38f,.68f);
            spray(p,d,.63f,size,.65f,.91f,i%4,i%2,{.86f,.95f,.89f});
        }
    }
};
}
inline Mesh generate(int variant,int lod){
    detail::Tree tree(std::clamp(variant,0,5),lod);
    tree.grow();
    return std::move(tree.output);
}
}
