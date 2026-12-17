#include "../src/world.hpp"
int main(){Pass::Scene s;s.make();fprintf(stderr,"%zu vertices, %zu indices, %zu trees\n",s.scene.vertices.size(),s.scene.indices.size(),s.forest.size());for(double t=0;t<=40;t+=2){auto f=Pass::camera(t,3840,1600,0,1,1);printf("%2.1f s: %5.2f m yaw %5.1f sun %.2f %.2f\n",t,f.eye.z,57.3*asinf(f.fw.x),f.solar.x,f.solar.y);} }
