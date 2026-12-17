#pragma once
#include "pines.hpp"

// Populus tremuloides. Metres, +Y up, root at (0,0,0). The mature trunk,
// crooked branch framework, fine twigs and leaf sprays are separate geometry.
namespace Aspens {
namespace detail {
using Pines::detail::P;
using Pines::detail::Node;
using Pines::detail::Random;
using Pines::detail::Y;
using Pines::detail::white;
using Pines::detail::sat;
using Pines::detail::smooth;
using Pines::detail::dir;
using Pines::detail::turn;
using Pines::detail::unit;
using Pines::detail::len;
using Pines::detail::cross;
using Pines::detail::dot;
using Pines::detail::lerp;
struct Form {
    float height, radius, crown, spread, lean, bend, lift, leafSize;
    int branches;
    P hue;
};
constexpr Form shapes[]={
    {6.1f, .075f, .17f,.91f,.38f,.085f,.74f,.85f, 29, {.97f,1.08f,1.00f}}, // young sucker
    {8.8f, .109f, .27f,1.46f,.46f,.145f,.91f,1.f, 36, {1.03f,.89f,.92f}}, // open ground
    {13.1f,.137f,.385f,1.56f,.58f,.089f,1.19f,1.07f,45, {.92f,1.04f,1.06f}}, // forest grown
    {11.3f,.145f, .38f,1.68f,1.18f,.26f,.89f,1.01f,37, {1.03f,.82f,.91f}} // wind bent
};

struct Aspen {
    // Reuse the transported bark rings and tapered twigs of the pine module.
    Pines::detail::Tree geometry{0,0};
    Random q;
    Form f;
    P axis, side;
    float phase;
    explicit Aspen(int variant):q{0xa79577u+19331u*uint32_t(variant)},f(shapes[variant]){
        phase=q.pick(0,turn);
        axis=dir(phase); side=cross(axis,Y);
        geometry.phase=phase; geometry.axis=axis; geometry.side=side;
    }
    P center(float h) const {
        float t=sat(h/f.height);
        float b=f.bend*smooth(.28f+.42f*h);
        return Y*h+axis*(f.lean*t*(1.46f-.46f*t)+b*(.61f*std::sin(.95f*h)+.23f*std::sin(1.81f*h)))
              +side*(b*(.50f*std::sin(1.28f*h)+.09f*std::sin(3.1f*h)));
    }
    float radius(float h) const {
        return .005f+f.radius*std::pow(1.f-sat(h/f.height),.81f)*
            (1+.025f*std::sin(3.6f*h+phase)+.54f*std::exp(-3.f*std::max(0.f,h)));
    }
    // White, smooth bark transitions to dark grey weathered bark near the
    // ground and dark brown wood on the smaller, still-growing branches.
    P colour(float r) const {
        return lerp({.127f,.092f,.066f},{.83f,.86f,.86f},smooth((r-.007f)/.047f));
    }
    void stem(){
        std::vector<Node> path;
        for(float h=-.46f;;h=std::min(f.height,h+(h<.54f?.118f:.26f))){
            float r=radius(h);
            float light=(.22f+.78f*smooth((h+.03f)*1.02f))*(1-.18f*smooth(h/f.height));
            path.push_back({center(h),r,colour(r)*light});
            if(h==f.height)break;
        }
        geometry.wood(path.data(),int(path.size()),13,phase,true);
        // Snapped twigs below the living canopy.
        for(float h=.84f;h<f.crown*f.height+1.6f;h+=q.pick(.16f,.45f)){
            float t=sat(h/(f.crown*f.height)), a=q.pick(0,turn);
            P d=dir(a), w=cross(d,Y);
            float length=radius(h)*1.3f+t*t*q.pick(.03f,.76f);
            float slope=q.pick(-.52f,.93f);
            Node dry[5];
            for(int i=0;i<5;i++){
                float s=i*.25f, r=.003f+.014f*(1.f-s);
                P p=center(h)+(d+w*q.pick(-.099f,.099f)+Y*(slope+.21f*(s-.5f)))*(s*length);
                dry[i]={p,r,colour(r)*.70f};
            }
            geometry.wood(dry,5,4,a);
            if(length<.43f)continue;
            for(int i=1;i<4;i++){
                P v=d*.47f+w*(i%2?.74f:-.74f)+Y*q.pick(-.43f,.65f);
                geometry.sliver(dry[i].p,dry[i].p+v*(.34f*length),.006f,.002f,colour(.004f));
            }
        }
    }

    // A half-metre shoot is bent along the woody centre of the source twig,
    // creating parallax between its two sides even at grazing incidence.
    void spray(P start,P direction,float size,P colour,float roll){
        constexpr float offsets[4]={.49f,.49f,.482f,.398f};
        int tile=int(q.pick(0,4));
        P along=unit(direction), e=unit(cross(along,std::abs(along.y)>.97f?axis:Y));
        P across=e*std::cos(roll)+cross(along,e)*std::sin(roll);
        P n=cross(across,along);
        if(n.y<0)n=n*(-1.f);
        if(q.maybe(.5f))across=across*(-1.f);
        float bend=q.pick(-.48f,.53f), width=q.pick(.77f,1.11f);
        float u0=.5f*(tile%2),v0=.5f*(tile/2), root=offsets[tile];
        float skew=q.pick(-.11f,.11f);
        auto k=geometry.base();
        for(int j=0;j<2;j++){
            for(float u:{0.f,root,1.f}){
                float x=(u-root)*width;
                P p=start+(across*x+along*(j-.022f+x*skew)+n*(bend*std::abs(x)))*size;
                P normal=unit(n*.54f+Y*.37f+along*(j*.92f-.24f)+across*(x*1.28f));
                geometry.add(p,normal,u0+.004f+u*.492f,v0+.496f-j*.492f,colour*(.66f+.48f*j),14);
            }
        }
        geometry.quad(k,k+1,k+4,k+3);
        geometry.quad(k+1,k+2,k+5,k+4);
    }
    void twig(P p,P d,P hue,float light,float scale){
        P axis=unit(d), w=unit(cross(axis,std::abs(axis.y)>.97f?side:Y));
        float length=scale*q.pick(.18f,.45f);
        P mid=p+axis*(length*.51f)+w*q.pick(-.049f,.049f);
        P end=p+axis*length+Y*q.pick(-.09f,.07f);
        P bark=colour(.005f)*light;
        geometry.sliver(p,mid,.005f,.0032f,bark);
        geometry.sliver(mid,end,.0032f,.0015f,bark);
        float roll=q.pick(-1.75f,1.75f);
        int n=q.maybe(.46f)?3:4;
        for(int i=0;i<n;++i){
            float s=float(i)/(n-1);
            P from=s<.5f ? lerp(p,mid,2*s) : lerp(mid,end,2*s-1);
            float sign=i%2==0?1:-1;
            P way=axis+w*(sign*q.pick(.46f,1.64f)*(1-s))+Y*q.pick(-.79f,.66f);
            float size=scale*q.pick(.33f,.54f);
            P tint=lerp({1.02f,.77f,.97f},{.83f,1.17f,1.05f},q.pick())*hue;
            roll+=q.pick(1.03f,2.13f);
            spray(from,way,size,tint*(light*q.pick(.72f,1.09f)),roll);
        }
    }

    // Lateral growth alternates left/right from the oblique parent limb.
    void lateral(P p,P direction,float length,P hue,float light,float scale){
        P d=unit(direction), w=unit(cross(d,std::abs(d.y)>.98f?axis:Y));
        float curve=q.pick(-.19f,.17f);
        Node limb[5];
        for(int i=0;i<=4;++i){
            float t=.25f*i, r=.0026f+(.008f+.007f*length)*(1-t);
            P v=p+(d*t+w*(4*t*(1-t)*curve)+Y*(.26f*t*(t-.91f)))*length;
            limb[i]={v,r,colour(r)*(.54f+.36f*t)};
        }
        geometry.wood(limb,5,3,q.pick());
        float sign=q.maybe(.5f)?1.f:-1.f;
        for(int i=1;i<=4;++i){
            sign=-sign;
            if(i<4 && q.maybe(i==1?.68f:.30f))continue;
            P way=unit(limb[i].p-limb[i-1].p)+w*(sign*q.pick(.48f,1.41f)*(1-.18f*i));
            way=way+Y*q.pick(-.48f,.43f);
            twig(limb[i].p,way,hue,light*(.67f+.079f*i),scale);
        }
    }
    void branch(float h,float az,float t){
        P p=center(h), d=dir(az), w=cross(d,Y);
        float envelope=(.53f+.49f*std::sin(3.39f*t+.18f))*(1-.63f*t*t*t*t);
        float length=f.spread*envelope*q.pick(.63f,1.07f)*(.93f+.13f*dot(axis,d));
        float rise=std::min((f.height-h)*(.64f+.31f*t),length*(f.lift+1.04f*t)*q.pick(.33f,1.32f));
        float bend=q.pick(-.29f,.30f), droop=q.pick(.05f,.53f);
        float radius0=std::min(.51f*radius(h),.015f+.011f*length);
        float scale=f.leafSize*q.pick(.86f,1.08f)*(1-.19f*std::pow(t,6.f));
        float light=q.pick(.68f,1.03f)*(.76f+.24f*t);
        P hue=f.hue*lerp({1.f,.82f,.83f},{.83f,1.14f,1.07f},q.pick());
        Node main[8];
        for(int i=0;i<8;i++){
            float s=i/7.f;
            P v=p+(d*s+w*(4*s*(1-s)*bend+q.pick(-.08f,.08f)*s))*length
                 +Y*(s*(rise+length*(droop*(s-1)+q.pick(-.068f,.068f))));
            float r=.0027f+radius0*(1-s)*(i==0?1.34f:1.f);
            main[i]={v,r,colour(r)*(i==0?.58f:.84f)};
        }
        geometry.wood(main,8,5,q.pick());
        float sign=q.maybe(.5f)?1.f:-1.f;
        for(int i=1;i<=7;++i){
            sign=-sign;
            if(i<7 && q.maybe(i==1?.48f:.13f))continue;
            float s=i/7.f;
            P forward=unit(main[i].p-main[i-1].p);
            P out=unit(d*.42f+forward*.58f+w*(sign*q.pick(.64f,1.37f)*(1-.64f*s))+Y*q.pick(-.35f,.48f));
            float size=q.pick(.48f,1.05f)*(.42f+.36f*length)*(1.12f-.35f*s);
            lateral(main[i].p,out,size,hue,light*(.62f+.38f*s),scale);
        }
    }

    Pines::Mesh grow(){
        stem();
        float start=f.crown*f.height;
        float az=phase;
        for(int i=0;i<f.branches;++i){
            float t=(i+q.pick(.06f,.93f))/f.branches;
            float h=start+(f.height-start-.42f)*t;
            az+=q.pick(1.66f,2.92f);
            branch(h,az,t);
        }
        twig(center(f.height-.18f),Y+axis*.14f,f.hue,.99f,f.leafSize);
        // Bark is a portrait scan with a 1.2 m vertical period. A slight
        // change of phase along the trunk breaks up successive eye scars.
        for(auto& v:geometry.output.vertices){
            if(v.mat==14) continue;
            v.mat=13;
            v.u+=phase+.123f*v.v+.06f*std::sin(1.59f*v.v+phase);
            v.v=-v.v*.78f;
        }
        return std::move(geometry.output);
    }
};
}
inline Pines::Mesh generate(int variant){
    return detail::Aspen(std::clamp(variant,0,3)).grow();
}
}
