kernel void glow(texture2d<float> input [[texture(0)]],texture2d<half,access::write> output [[texture(1)]],uint2 id [[thread_position_in_grid]]){
    if(id.x>=output.get_width()||id.y>=output.get_height())return;
    float2 step=float2(1.f/input.get_width(),1.f/input.get_height());
    float2 uv=(float2(id)+.5)/float2(output.get_width(),output.get_height());
    float3 col=0;
    for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){
        float k=(x==0?6:x*x==1?4:1)*(y==0?6:y*y==1?4:1)/256.f;
        col+=k*input.sample(samp,uv+float2(x,y)*step*1.52).rgb;
    }
    output.write(half4(half3(cleanHDR(col)),1),id);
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
// Sparse, out-of-focus motes on the front element. Intensity is local
// to the solar image, with an elliptical circle of confusion.
inline float dust(float2 p,float seed){
    float2 q=floor(p);
    float2 center=.2+.6*float2(h12(q+seed),h12(q+6.15+seed));
    float size=.028+.13*h12(q-7.9+seed);
    float x=length((fract(p)-center)*float2(1,.70))/size;
    float f=h12(q+11.7+seed);
    return smoothstep(.925,1.f,f)*(1-smoothstep(.56,1.31,x))*(.62+.38*smoothstep(.5,.91,x));
}
inline float3 lens(float2 p,float2 src,float alpha){
    float2 v=p-src;
    float streak=(.55*exp(-900*abs(v.y))+.18*exp(-260*abs(v.y))+.048*exp(-83*abs(v.y)))*exp(-7.3*abs(v.x));
    streak*=.78+.12*cos(v.x*51)+.07*cos(v.x*94)+.03*cos(v.x*113);
    streak+=.17*exp(-1980*abs(v.y)-3.4*abs(v.x));
    streak+=.057*exp(-1300*abs(v.y-.0022)-9.8*abs(v.x));
    streak+=.049*exp(-810*abs(v.y+.0018)-7.3*abs(v.x));
    float3 c=streak*float3(.203,.353,.612);
    c+=float3(.115,.057,.018)*exp(-length(v)*10);
    // Opposed, off-axis internal reflections along the line through the optical centre.
    float2 q=(p+.65*src)*float2(1,.83);
    c+=float3(.04,.021,.011)*ring(q,.056);
    c+=float3(.002,.016,.018)*ring((p+1.12*src)*float2(1,.82),.019);
    c+=float3(.012,.029,.031)*exp(-1500*dot(q,q));
    c+=float3(.018,.007,.003)*ring(p+1.52*src,.123);
    c+=float3(.005,.016,.028)*exp(-125*dot(p-.57*src,p-.57*src));
    return c*alpha;
}
// Integrate a horizontal point-spread tail for highlights anywhere in
// the image, including a sun reflection split up by small capillary waves.
inline float3 horizontalScatter(texture2d<float> image,float2 uv,float radius){
    float3 f=0;
    for(int i=-12;i<=12;i++){
        float x=float(i)/12;
        float3 c=image.sample(samp,uv+float2(x*radius,0)).rgb;
        float light=dot(c,float3(.34,.55,.11));
        float a=smoothstep(.72,2.4,light);
        f+=min(c,4.7f)*a*(1-abs(x))/12.f;
    }
    return f;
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
    float3 halo=.61*horizontalScatter(g1,coord,.027)
                +.29*horizontalScatter(g2,coord,.081)
                +.10*horizontalScatter(g3,coord,.184);
    c+=halo*float3(.029,.047,.085);
    c+=lens((coord-.5)*screen,src,vis);
    float2 delta=p-src;
    float2 glass=p+f.head.xy*float2(.57,-.63);
    float diff=length(delta);
    float sparkle=dust(glass*37.4,11)*.39+dust(glass*62.1,42)*.95+dust(glass*117.6,32)*.6;
    float veil=exp(-diff*11.37);
    c+=float3(1,.684,.399)*vis*veil*sparkle*(.45+.13*exp(-diff*27.3));
    c+=warm*(fBm(glass*261)*.0046+fBm(glass*49)*.012)*vis*veil;
    c+=float3(.0072,.0048,.0022)*vis*exp(-sq((length((glass-float2(.151,.465))*float2(1,.89))-.57)*112));
    float falloff=1-1.42*v;
    float3 film=printFilm(cleanHDR(c)*falloff*1.013);
    float shadow=1-smoothstep(.0,.234,film.g);
    film*=mix(float3(1),float3(.92,.983,1.01),shadow);
    float3 out=pow(film,float3(1/2.2));
    float grain=h12(float2(id)+fract(f.sample.z*.71828f)*117)-h12(float2(id).yx+f.sample.z*.6923);
    out=out*.986+float3(.005,.01,.016)+(.006+.008*sqrt(film.g))*grain;
    dest.write(float4(out,1),id);
}
