// In-car sound for the 40 s drive. No samples or external DSP libraries.
// clang++ -O3 -std=c++17 src/audio.cpp -o build/audio && build/audio
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <fstream>
#include <stdexcept>
#include <vector>

namespace {
constexpr int rate = 48000, frames = 40 * rate, lead = rate, n = frames + lead;
constexpr double tau = 6.283185307179586;
using Track = std::vector<float>;
using Stereo = std::array<Track,2>;

double speed(double t) { return 14. + 1.15*sin(.255*t-.3) + .65*cos(.47*t+.9); }
double accel(double t) { return .255*1.15*cos(.255*t-.3) - .47*.65*sin(.47*t+.9); }
double travel(double t) {
    return 14.*t - 1.15/.255*(cos(.255*t-.3)-cos(-.3)) + .65/.47*(sin(.47*t+.9)-sin(.9));
}
double sq(double x) { return x*x; }
double smooth(double x) {
    x = std::clamp(x,0.,1.);
    return x*x*(3.-2.*x);
}
struct Noise {
    uint32_t s;
    double uniform() {
        s ^= s<<13; s ^= s>>17; s ^= s<<5;
        return s*(1./4294967296.);
    }
    double operator()() {
        const double a = uniform(), b = uniform();
        return 2.*(a+b+uniform()) - 3.;
    }
};
double randomPoint(int i, uint32_t seed) {
    uint32_t x = uint32_t(i) + seed*0x3f8dc6eb;
    x = (x^(x>>16))*0x7feb352d;
    x = (x^(x>>15))*0x846ca68b;
    return (x^(x>>16))*(2./4294967296.)-1.;
}
// Stationary fields in road coordinates. The back wheels encounter the
// *same* texture as the fronts after the speed-dependent wheelbase delay.
double field(double x, uint32_t seed) {
    const int i = int(floor(x));
    const double u = smooth(x-i);
    return (1.-u)*randomPoint(i,seed)+u*randomPoint(i+1,seed);
}
struct Filter {
    enum Type { low, high, band, peak };
    double b0,b1,b2,a1,a2,z1=0.,z2=0.;
    Filter(Type kind, double hz, double q=.707, double db=0.) {
        const double w = tau*hz/rate, c = cos(w), a = sin(w)/(2.*q);
        const double g = pow(10.,db/40.);
        double norm = 1.+a;
        a1 = -2.*c;
        a2 = 1.-a;
        if(kind==low) { b0=b2=(1.-c)*.5; b1=2.*b0; }
        if(kind==high){ b0=b2=(1.+c)*.5; b1=-2.*b0; }
        if(kind==band){ b0=a; b1=0.; b2=-a; }
        if(kind==peak){ b0=1.+a*g; b1=-2.*c; b2=1.-a*g; norm=1.+a/g; a2=1.-a/g; }
        b0/=norm; b1/=norm; b2/=norm; a1/=norm; a2/=norm;
    }
    double operator()(double x) {
        const double y = b0*x+z1;
        z1 = b1*x-a1*y+z2;
        z2 = b2*x-a2*y;
        return y;
    }
};
using F = Filter;

struct Event { double t, amp, skew; };
// Cross-seams. Time is measured at contact with the front left wheel.
constexpr Event seams[] = {
    {3.84,.65,.008},{10.17,.42,-.017},{12.60,.83,.021},
    {20.53,.60,-.007},{29.22,1.,-.011},{34.06,.45,.010},{38.42,.63,.009}
};

Track wheel(bool right, bool rear) {
    const int side = right ? 913 : 85;
    const int id = side + (rear ? 17 : 1);
    Noise rng{uint32_t(id)*726149u};
    F spring(F::high,21), body(F::low,168,.64), hub(F::band,137+id%25,1.8);
    F wall(F::peak,202.+(id%27),3.7,4.5), panel(F::low,880);
    F tread(F::band,580.,.94), displaced(F::band,1340,.72), mist(F::band,3190,.85);
    F sand(F::high,910), pop(F::band,1700,1.2);
    Track out(n);
    double spray=0., grit=0.;
    for(int i=0;i<n;++i) {
        const double t = (i-lead)/double(rate);
        const double r = speed(t)/14.;
        const double x = travel(t) - (rear ? 2.71 : 0.);
        const double fine = x + (rear ? .009*field(.41*x,side+391) : 0.);
        // Aggregate, wheel track, tar repairs and wet sections at different scales.
        const double wet = smooth(.45+.42*field(x*.047,11)+.16*field(x*.14,side)+
                               .16*field(x*.74,side+7)+.09*field(x*2.,side+9));
        const double rough = 1.+.32*field(x*.056,29)+.23*field(x*.38,side+11)+
                            .14*field(x*2.7,side+27)+.14*field(x*6.2,side+47);
        const double load = rough*(1.+.057*field(t*3.,id+84));
        const double profile = .72*field(x*8.,side+3)+.91*field(fine*19.,side+4)+
                           .62*field(fine*43.,side+5)+.39*field(fine*94.,side+6);
        const double thrum = body(spring(profile+.72*rng()));
        const double knuckle = hub(profile+rng());
        const double rubber = wall(panel(1.05*rng()+.29*field(fine*164.,side+14)));
        const double hiss = tread(rng());
        const double sheen = displaced(rng());
        const double fizz = mist(sand(rng()));
        // Small, intermittent spray impacts against the wheel well.
        spray *= .994;
        grit *= .976;
        if(rng.uniform()<.00036+.0037*wet) spray += rng.uniform();
        if(rng.uniform()<.00068*load) grit += rng.uniform();
        const double grains = pop((.21*spray+.39*grit)*rng());
        const double road = load*(.44*thrum+.26*knuckle+.51*rubber+.18*hiss);
        const double water = (.13+.79*wet)*(.14*sheen+.090*fizz)+.26*grains;
        out[i] = float( r*(r*road+sq(r)*water*(rear?.87:1.)) );
    }
    for (auto ev : seams) {
        const double time = ev.t + (rear ? 2.71/speed(ev.t) : 0.) + (right ? ev.skew : 0.);
        const int start = lead+int(time*rate);
        const double amp = ev.amp*(1.+.14*rng())*(rear?.78:1.);
        const double f = (rear?46.:54.) + 3.*rng();
        F slap(F::band,415.+rng()*50.,.77);
        for(int i=start;i<start+rate/3 && i<n;++i){
            const double t = (i-start)/double(rate), u=t-.021;
            const double flex = 1.55*sin(tau*f*t+.22)*exp(-27.*t)+.64*sin(tau*93.*t)*exp(-30.*t);
            const double impact = slap(rng())*(exp(-60.*t)*2.65 + (u>0?.90*exp(-105.*u):0.));
            const double secondary = u>0 ? sin(tau*154.*u)*.45*exp(-59.*u) : 0.;
            out[i] += float(amp*smooth(t/.003)*(flex+impact+secondary));
        }
    }
    return out;
}

// Airflow over each front quarter pane and the A-pillar.
Track window(bool right) {
    const int id=right?831:202;
    Noise rng{uint32_t(id)*312837u};
    F buffet(F::band,83,.68), air(F::band,300,.54), trim(F::band,right?1020:969,1.16);
    F seal(F::band,1950,1.23), shell(F::low,3540);
    Track out(n);
    for(int i=0;i<n;++i) {
        const double t=(i-lead)/double(rate), x=travel(t);
        const double flow = (speed(t)+1.4*field(.28*t,27)+.96*field(t*.78,id))/14.;
        const double pressure = 1.+.24*field(x*.13,id+5)+.13*field(x*.72,id+7);
        const double vortex = 1.+.27*field(t*1.21,id+4)+.09*field(t*6.,id+9);
        const double bass = buffet(rng()), mid=air(rng()), edge=trim(rng()), top=seal(rng());
        out[i] = float(sq(flow)*pressure*shell(1.43*bass+flow*(.64*mid+vortex*(.23*edge+.10*top))));
    }
    return out;
}

// A low, lightly loaded four-stroke six. Firing every third of a turn,
// with unequal cylinder amplitudes, gear lash, and slow intake fluctuations.
Track engine() {
    Noise rng{571211};
    F crank(F::low,470), inlet(F::band,233,.88), mechanical(F::band,810,.95);
    F shield(F::peak,145.,2.,3.4), throat(F::peak,79.,3.4,1.7);
    F valveCover(F::band,940,1.45);
    constexpr double ignition[6]={1.02,.98,.90,1.05,.94,1.11};
    double turn=0.;
    Track out(n);
    for(int i=0;i<n;++i) {
        const double t=(i-lead)/double(rate);
        const double pedal = smooth(.47+.80*accel(t+.14)+.058*field(1.4*t,9));
        const double load = .39+.82*pedal+.075*field(t*4.,531);
        const double rpm = 103.*speed(t)+38.*(pedal-.5)+6.*field(t*6.,27)+3.*field(9.*t,555);
        turn += rpm/(60.*rate);
        const double stroke = 3.*turn;
        const double a = tau*stroke + .064*field(stroke,93);
        const double b = tau*turn;
        const int c = int(stroke)%6;
        const double balance = smooth(stroke-floor(stroke));
        const double pressure = (1.-balance)*ignition[c]+balance*ignition[(c+1)%6]+.121*field(stroke,713);
        const double block = (.45*sin(a)+.25*sin(2.*a+.57)+.19*sin(3.*a+1.02)
                   +.102*sin(4.*a+1.7)+.063*sin(5.*a+.51)+.053*sin(6.*a+1.98))*pressure;
        const double rotary = .077*sin(b)+.068*sin(1.5*b+.5)+.036*sin(2.*b+.2)+.052*sin(4.5*b+.7);
        const double breath = inlet(rng())*(1.+.46*sin(a-.42)), valve=mechanical(rng());
        const double mesh = sin(21.*b+.49*field(49.*t,334)+.56*sin(b));
        const double lifter = valveCover(rng())*sq(sq(.5+.5*cos(a+.35)));
        out[i] = float(.77*throat(shield(crank(load*block+rotary)))+
                       (.39+.52*load)*breath + (.15+.12*load)*valve+
                       (.012+.009*load)*mesh+.19*lifter);
    }
    return out;
}

// Muted movement where the padded trim bears on the centre console.
Track trim() {
    Noise rng{1976};
    Track out(n);
    F cloth(F::band,1160.,.86), leather(F::band,488.,2.3), catchPlate(F::band,1840.,3.5);
    for (auto ev : seams) {
        const double first = ev.t + .048 + .02*rng();
        const double force = sq(ev.amp)*(.93+.15*rng());
        double slips = 0.;
        const int offset = lead+int(first*rate);
        for(int i=offset;i<offset+rate/2 && i<n;++i){
            const double t = (i-offset)/double(rate);
            const double aft = t-2.71/speed(ev.t);
            const double pinch = smooth(t/.034)*exp(-23.*t)+.64*smooth(aft/.023)*exp(-24.*aft);
            slips *= .991;
            if (rng.uniform()<.00081) slips += .31+.4*rng.uniform();
            const double buzz = leather(rng()), rub = cloth(rng());
            const double tick = catchPlate(rng())*(exp(-220.*t)+.34*exp(-190.*fabs(aft)));
            out[i]=float(force*(pinch*(.35+slips)*(.82*buzz+.41*rub)+.32*tick));
        }
    }
    return out;
}

struct Point { double x,y,z; };
// First-order image sources for the side glass, firewall, parcel shelf,
// headliner and floor. Listener is slightly left of the cabin centre.
void place(Stereo& mix, const Track& dry, Point p, double level) {
    const Point sources[] = {p,{-1.52-p.x,p.y,p.z},{1.52-p.x,p.y,p.z},
        {p.x,1.52-p.y,p.z},{p.x,-3.18-p.y,p.z},{p.x,p.y,2.56-p.z},{p.x,p.y,-p.z}};
    constexpr double reflect[]={1.,.32,.32,.27,.15,.18,.13};
    for(int ear=0;ear<2;++ear) {
        const double sign = ear==0?-1.:1.;
        const Point head{-.35+.085*sign,0.,1.02};
        for(int k=0;k<7;++k) {
            const Point q = sources[k];
            const double d = sqrt(sq(q.x-head.x)+sq(q.y-head.y)+sq(q.z-head.z));
            const double shadow = std::clamp(-sign*(q.x+.35)/d,0.,1.);
            const double cutoff = (k==0 ? 16000. : 2600.) / (1.+7.*shadow);
            const double alpha = 1.-exp(-tau*cutoff/rate);
            const double gain = level*reflect[k]/(.57+.57*d);
            const double delay = d*rate/343.;
            const int j = int(delay);
            const double frac = delay-j;
            double state=0.;
            for(int i=j+1;i<n;++i) {
                const double tap = (1.-frac)*dry[i-j]+frac*dry[i-j-1];
                state += alpha*(tap-state);
                mix[ear][i] += float(gain*state);
            }
        }
    }
}
void finish(Stereo &mix) {
    for(Track &tr : mix) {
        F dc(F::high,23.,.8), body(F::peak,68.,2.9,1.6), box(F::peak,118.,3.1,1.1);
        F mids(F::peak,305.,1.02,1.1), treble(F::low,8130.,.61);
        for(int i=0;i<n;++i){
            const double t=(i-lead)/double(rate);
            const double envelope=smooth(t/.46)*smooth((40.-t)/.77);
            tr[i]=float(envelope*treble(mids(box(body(dc(tr[i]))))));
        }
    }
}
void wav(const char *file, const Stereo &mix, double gain) {
    std::ofstream out(file,std::ios::binary);
    out.exceptions(std::ios_base::failbit | std::ios_base::badbit);
    auto bits = [&](uint32_t x, int bytes=4) {
        for(int i=0;i<bytes;++i) out.put(char((x>>(8*i))&255u));
    };
    out<<"RIFF"; bits(36+6*frames); out<<"WAVEfmt "; bits(16);
    bits(1,2); bits(2,2); bits(rate); bits(rate*6); bits(6,2); bits(24,2);
    out<<"data"; bits(frames*6);
    Noise rng{370601};
    double energy=0., top=0.;
    for(int i=lead;i<n;++i) {
        for(auto &tr : mix) {
            const double v = gain*tr[i];
            energy+=v*v; top=std::max(top,fabs(v));
            if(!std::isfinite(v) || fabs(v)>=1.) throw std::runtime_error("Invalid sample");
            const double u=rng.uniform();
            bits(uint32_t(lround(v*8388607.+u-rng.uniform())),3);
        }
    }
    std::printf("%s: %.3f s, %.2f dBFS RMS, %.2f dBFS peak\n",file,frames/double(rate),
        10.*log10(energy/(2.*frames)),20.*log10(top));
}
}

int main() {
    Stereo mix{Track(n),Track(n)};
    for(bool right: {false,true}) {
        const double x=right?.64:-.64;
        place(mix,wheel(right,false),{x,.61,.18},1.);
        place(mix,wheel(right,true),{x,-1.29,.21},.85);
        place(mix,window(right),{1.08*x,.38,.94},.78);
    }
    place(mix,engine(),{.0,.73,.43},.78);
    place(mix,trim(),{-.012,.16,.51},.68);
    finish(mix);
    wav("assets/drive.wav",mix,.077);
}
