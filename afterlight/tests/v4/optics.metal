kernel void glow(texture2d<float> input [[texture(0)]],texture2d<half,access::write> output [[texture(1)]],uint2 id [[thread_position_in_grid]]){
    if(id.x>=output.get_width()||id.y>=output.get_height())return;
    float2 step=float2(1.f/input.get_width(),1.f/input.get_height());
    float2 uv=(float2(id)+.5)/float2(output.get_width(),output.get_height());
    float3 col=0;
    for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){
        float k=(x==0?6:x*x==1?4:1)*(y==0?6:y*y==1?4:1)/256.f;
        col+=k*input.sample(samp,uv+float2(x,y)*step*1.52).rgb;
    }
    output.write(half4(half3(col),1),id);
}
inline float3 printFilm(float3 v){
    // Soft shoulder plus luminance-dependent dye desaturation.
    v=max(v,0.f);
    float l=dot(v,float3(.25,.68,.07));
    float3 density=v*(2.18*v+.195)/(v*(2.135*v+.89)+.235);
    density=mix(density,float3(dot(density,float3(.23,.66,.11))),.038+.13*smoothstep(.91,4.f,l));
    return clamp(density,0.f,1.f);
}
inline float ring(float2 q,float r){
    float d=length(q)/r;
    return exp(-sq((d-1)*15))*.7+.27*exp(-sq(d*1.3));
}
inline float3 lens(float2 p,float2 src,float alpha){
    float2 v=p-src;
    float streak=(.55*exp(-900*abs(v.y))+.18*exp(-260*abs(v.y))+.048*exp(-83*abs(v.y)))*exp(-7.3*abs(v.x));
    streak*=.86+.14*cos(v.x*67);
    float3 c=streak*float3(.245,.39,.61);
    c+=float3(.115,.057,.018)*exp(-length(v)*10);
    // Opposed, off-axis internal reflections along the line through the optical centre.
    float2 q=(p+.65*src)*float2(1,.83);
    c+=float3(.04,.021,.011)*ring(q,.056);
    c+=float3(.003,.026,.032)*ring((p+1.12*src)*float2(1,.82),.019);
    c+=float3(.012,.029,.031)*exp(-1500*dot(q,q));
    c+=float3(.025,.01,.004)*ring(p+1.52*src,.123);
    c+=float3(.005,.016,.028)*exp(-125*dot(p-.57*src,p-.57*src));
    return c*alpha;
}
kernel void printFrame(constant Frame& f [[buffer(0)]],const device float *reading [[buffer(1)]],
             texture2d<float> plate [[texture(0)]],texture2d<float> g1 [[texture(1)]],
             texture2d<float> g2 [[texture(2)]],texture2d<float> g3 [[texture(3)]],
             texture2d<float> g4 [[texture(4)]],texture2d<float> g5 [[texture(5)]],
             texture2d<float> g6 [[texture(6)]],texture2d<float,access::write> dest [[texture(7)]],
             uint2 id [[thread_position_in_grid]]){
    if(any(id>=uint2(f.screen.xy)))return;
    float2 uv=(float2(id)+.5)/f.screen.xy;
    float2 screen=float2(1,f.screen.y/f.screen.x);
    float2 p=(uv-.5)*screen;
    float v=dot(p,p);
    float2 coord=.5+(uv-.5)*(.998-.012*v);
    float2 ab=(uv-.5)*v*.0023;
    float3 c=float3(plate.sample(samp,coord+ab).r,plate.sample(samp,coord).g,plate.sample(samp,coord-ab).b);
    float3 bloom=.31*g1.sample(samp,coord).rgb+.22*g2.sample(samp,coord).rgb+.17*g3.sample(samp,coord).rgb
                  +.125*g4.sample(samp,coord).rgb+.105*g5.sample(samp,coord).rgb+.07*g6.sample(samp,coord).rgb;
    c=c*.91+.09*bloom;
    float vis=reading[1];
    float2 src=(f.solar.xy-.5)*screen;
    c+=lens((coord-.5)*screen,src,vis);
    float falloff=1-1.42*v;
    float3 film=printFilm(c*falloff*.99);
    float3 out=pow(film,float3(1/2.2));
    float grain=h12(float2(id)+fract(f.sample.z*.71828f)*117)-h12(float2(id).yx+f.sample.z*.6923);
    out=out*.986+float3(.006,.011,.016)+(.006+.009*sqrt(film.g))*grain;
    dest.write(float4(out,1),id);
}
