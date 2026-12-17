#include "../src/pines.hpp"
#include <cstdio>
#include <cassert>
#include <functional>
using namespace Pines;
using namespace Pines::detail;
constexpr int tex=1254;
unsigned char rgba[tex][tex][4];
int main(int argc,char** argv){
    int w=argc>1?std::atoi(argv[1]):460,h=int(2.6*w),cols=w*6,rows=h*2;
    float angle=argc>2 ? float(std::atof(argv[2])):.7f;
    bool render=argc>1, detailPass=argc>3;
    float extent=detailPass ? float(std::atof(argv[3])):10.5f;
    if(detailPass)rows=h;
    std::vector<uint8_t> rgb(rows*cols*3,245);
    if(render && !fread(rgba,sizeof rgba,1,stdin))return 1;
    for(int lod=0;lod<(detailPass?1:2);lod++)for(int variant=0;variant<6;variant++){
        auto tree=generate(variant,lod);
        auto &v=tree.vertices;
        float rad=0,top=0;
        int leaves=0;
        for(auto &a:v){
            assert(std::isfinite(a.x+a.y+a.z+a.nx+a.ny+a.nz+a.u+a.v+a.r+a.g+a.b));
            assert(std::abs(a.nx*a.nx+a.ny*a.ny+a.nz*a.nz-1)<.01f);
            if(a.mat==2)assert(a.u>=0 && a.v>=0 && a.u<=1 && a.v<=1);
            rad=std::max(rad,std::sqrt(a.x*a.x+a.z*a.z));
            top=std::max(top,a.y);
        }
        for(auto ix:tree.indices){
            assert(ix<v.size());
            if(v[ix].mat==2)leaves++;
        }
        std::fprintf(stderr,"variant %d, lod %d: v=%5zu, tri=%5zu, needles=%5d, H %.2fm, R %.2fm\n",variant,lod,v.size(),tree.indices.size()/3,leaves/3,top,rad);
        if(!render)continue;
        float scale=w/extent;
        std::vector<float> z(w*h,100);
        P right=dir(angle), forw=cross(right,Y);
        P sun=unit(P{-.8f,.42f,-.5f});
        for(auto &a:v){
            P p{a.x,a.y,a.z};
            a.x=w*.5f+dot(p,right)*scale;
            a.y=h-(detailPass?.04f:.5f)*scale-p.y*scale;
            a.z=dot(p,forw);
        }
        for(size_t j=0;j<tree.indices.size();j+=3){
            auto&a=v[tree.indices[j]],&b=v[tree.indices[j+1]],&c=v[tree.indices[j+2]];
            float det=(a.x-c.x)*(b.y-c.y)-(a.y-c.y)*(b.x-c.x);
            if(std::abs(det)<1e-8f)continue;
            int x0=std::max(0,int(std::min({a.x,b.x,c.x}))),x1=std::min(w-1,int(std::max({a.x,b.x,c.x})));
            int y0=std::max(0,int(std::min({a.y,b.y,c.y}))),y1=std::min(h-1,int(std::max({a.y,b.y,c.y})));
            for(int y=y0;y<=y1;++y)for(int x=x0;x<=x1;++x){
                float s=((x+.5f-c.x)*(b.y-c.y)-(y+.5f-c.y)*(b.x-c.x))/det;
                float t=((a.x-c.x)*(y+.5f-c.y)-(a.y-c.y)*(x+.5f-c.x))/det;
                float r=1-s-t;
                if(s<0||t<0||r<0)continue;
                #define VAL(name) (a.name*s+b.name*t+c.name*r)
                float depth=VAL(z);
                if(depth>z[y*w+x]) continue;
                P normal=unit({VAL(nx),VAL(ny),VAL(nz)});
                P color={.139f,.096f,.067f};
                if(a.mat==2){
                    auto &p=rgba[int(VAL(v)*tex)][int(VAL(u)*tex)];
                    if(p[3]<100) continue;
                    color=P{p[0]/255.f,p[1]/255.f,p[2]/255.f};
                    color=color*color;
                }
                z[y*w+x]=depth;
                P tint{VAL(r),VAL(g),VAL(b)};
                color=color*tint*(.43f+1.29f*std::max(0.f,dot(normal,sun)));
                uint8_t* out=rgb.data()+((y+lod*h)*cols+x+variant*w)*3;
                out[0]=255*std::sqrt(sat(color.x));out[1]=255*std::sqrt(sat(color.y));out[2]=255*std::sqrt(sat(color.z));
                #undef VAL
            }
        }
    }
    if(render){
        printf("P6\n%d %d\n255\n",cols,rows);
        std::fwrite(rgb.data(),rgb.size(),1,stdout);
    }
}
