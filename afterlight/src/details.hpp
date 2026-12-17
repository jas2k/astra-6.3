// Functions included inside the world builder. World space is in metres.
    void granite(P p,float size,uint32_t seed,int baseSides){
        Rng random{seed*13867u+99181u};
        float a=random(0,tau),sx=size*random(.69f,1.31f),sz=size*random(.69f,1.3f),sy=size*random(.41f,1.02f);
        P axis=horizontal(a),b=cross(axis,Y);
        P tint=P{.76f,.83f,.89f}*random(.59f,1.1f);
        P offset=axis*random(-.32f,.32f)+b*random(-.29f,.29f);
        float shift=random(0,221),squareness=random(.52f,.87f);
        auto vertex=[&](float u,float v){
            auto curve=[&](float n){return copysignf(powf(abs(n),squareness),n);};
            float r=curve(cosf(v)),q=curve(sinf(v));
            P local={curve(cosf(u))*r,q,curve(sinf(u))*r};
            float g=fb(local.x*1.1f+shift+local.y*.49f,local.z*1.3f-local.y*.86f);
            float h=fb(local.z*3.1f+shift+local.y*1.93f,local.x*3.2f-local.y*1.6f);
            float fracture=sm(-.23f,-.187f,.71f*local.y+.35f*local.x+.18f*local.z+.12f*g);
            P d=local*(.883f+.112f*g+.048f*h+.076f*fracture);
            return p+axis*d.x*sx+b*d.z*sz+(Y+offset)*sy*d.y;
        };
        int cols=baseSides*3,rows=baseSides+2;
        for(int j=0;j<=rows;j++)for(int i=0;i<cols;i++){
            float u=(i+random(-.15f,.15f))*tau/cols;
            float v=(-.19f+.44f*(j+random(-.21f,.21f))/rows)*tau;
            if(j==rows)v=tau*.25f;
            P q=vertex(u,v);
            P du=vertex(u+.069f,v)-vertex(u-.069f,v);
            P dv=vertex(u,v+.065f)-vertex(u,v-.065f);
            P N=cross(dv,du);
            if(j==rows||simd_length(N)<.00001f)N=Y;
            else N=unit(N);
            int k=scene.v(q,N,q.x,q.z,tint*(.29f+.85f*sm(-.21f,.32f,(q.y-p.y)/sy)),8);
            int l=(i?k-1:k+cols-1);
            if(j)scene.quad(l-cols,k-cols,k,l);
        }
    }
    void litter(int z0,int len){
        int start=index();
        Rng r{uint32_t(z0)*993827u+4507u};
        for(int i=0;i<len*20;i++){
            float z=z0+r(0,len),a=r(3.28f,4.27f);
            if(r.chance(.064f))a=r(.16f,3.55f);
            float d=a*(r.chance(.5f)?-1:1);
            if(noise(z*.22f,d*.68f)<-.12f)continue;
            P q=ground(d,z)+Y*(a<=3.35f?.005f:.012f);
            P c=P{.324f,r(.099f,.211f),.014f}*r(.4f,1.f);
            float angle=r(0,tau),size=r(.014f,.043f);
            P t=horizontal(angle)*size,b=cross(t,Y);
            int k=scene.v(q-t*.65f,Y,0,0,c,9);
            scene.v(q-b*.61f,Y,.5,0,c*.89f,9);
            scene.v(q+t+Y*r(.002f,.011f),Y,1,1,c,9);
            scene.v(q+b*.61f,Y,.5,1,c*1.1f,9);
            scene.quad(k,k+1,k+2,k+3);
        }
        cut(start,z0-1,z0+len+1,92);
    }
    void migration(){
        // Local coordinates for a distant group of geese. The vertex stage poses
        // both wings and integrates the flight path at each exposure time.
        int start=index();
        for(int n=0;n<5;n++){
            auto point=[&](P p,float bend=0.f){return scene.v(p,Y,n,bend,P{.066f,.064f,.056f},15);};
            const float sections[][4]={{-.52,.03,.021,.022},{-.35,.015,.088,.061},{-.15,0,.129,.117},
                {.085,.02,.145,.116},{.222,.055,.069,.061},{.32,.08,.037,.036},{.48,.093,.028,.034},
                {.55,.111,.048,.045},{.63,.105,.032,.031},{.73,.086,.009,.006}};
            for(int j=0;j<10;j++)for(int k=0;k<8;k++){
                float a=tau*k/8;
                auto s=sections[j];
                int i=point(P{s[0],s[1]+s[3]*cosf(a),s[2]*sinf(a)});
                int prev=k?i-1:i+7;
                if(j)scene.quad(prev-8,i-8,i,prev);
            }
            for(float side:{-1.f,1.f}){
                const float outline[][4]={{.085,.129,-.24,.015},{.27,.125,-.243,.021},{.48,.173,-.229,.042},
                    {.64,.143,-.205,.044},{.79,.042,-.205,.038},{.91,-.139,-.18,.027}};
                for(int j=0;j<6;j++){
                    auto a=outline[j];int k=point(P{a[1],a[3],side*a[0]},1);
                    point(P{a[2],a[3]-.028f,side*a[0]},1);
                    if(j)scene.quad(k-2,k-1,k+1,k);
                }
            }
        }
        cut(start,290,710,980);
    }
