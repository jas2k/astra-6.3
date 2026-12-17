// Afterlight. Headless C++17 renderer for Apple GPUs; Objective-C++ is only the Metal and ImageIO bridge.
#import <Foundation/Foundation.h>
#import <Metal/Metal.h>
#import <CoreGraphics/CoreGraphics.h>
#import <ImageIO/ImageIO.h>
#include "world.hpp"
#include <chrono>
#include <cstdlib>
using namespace Pass;
using Texture=id<MTLTexture>;
using Buffer=id<MTLBuffer>;
using Command=id<MTLCommandBuffer>;
using Render=id<MTLRenderCommandEncoder>;
using Compute=id<MTLComputeCommandEncoder>;
using Kernel=id<MTLComputePipelineState>;
using Pipeline=id<MTLRenderPipelineState>;
static void check(bool valid,const char* what,NSError* e=nil){
    if(!valid){fprintf(stderr,"Error: %s (%s)\n",what,e?e.localizedDescription.UTF8String:"");exit(1);}
}
static double now(){return std::chrono::duration<double>(std::chrono::steady_clock::now().time_since_epoch()).count();}
static NSString* ns(const std::string& path){return [NSString stringWithUTF8String:path.c_str()];}
constexpr int fps=24;
static_assert(sizeof(Vert)==48 && sizeof(Instance)==48 && sizeof(Frame)==176,
              "C++ / MSL layout mismatch");
struct Renderer {
    id<MTLDevice> gpu;
    id<MTLCommandQueue> queue;
    id<MTLLibrary> lib;
    id<MTLDepthStencilState> closer,shadowTest;
    Pipeline solid,occluder,sky;
    Kernel visibility,integrator,optics,blur;
    Texture assets[13],shadow,world,depth,reflection,lakeDepth,sum,glow[6],finalImage;
    Buffer vertices,indices,transforms,meter;
    Scene earth;
    int w,h,spp;
    float shutter;
    double stats=0;
    Pipeline pipeline(NSString* v,NSString* frag,bool lights=false){
        auto desc=[MTLRenderPipelineDescriptor new];
        desc.vertexFunction=[lib newFunctionWithName:v];
        desc.fragmentFunction=[lib newFunctionWithName:frag];
        desc.depthAttachmentPixelFormat=MTLPixelFormatDepth32Float;
        if(!lights)desc.colorAttachments[0].pixelFormat=MTLPixelFormatRGBA16Float;
        NSError *e=nil;
        auto p=[gpu newRenderPipelineStateWithDescriptor:desc error:&e];
        check(p!=nil,frag.UTF8String,e);return p;
    }
    Kernel kernel(NSString* name){
        NSError* e=nil;
        auto k=[gpu newComputePipelineStateWithFunction:[lib newFunctionWithName:name] error:&e];
        check(k!=nil,name.UTF8String,e);return k;
    }
    Texture target(MTLPixelFormat fmt,int width,int height,MTLTextureUsage use,bool shared=false,bool mips=false){
        auto d=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:fmt width:width height:height mipmapped:mips];
        d.usage=use;d.storageMode=shared?MTLStorageModeShared:MTLStorageModePrivate;
        auto t=[gpu newTextureWithDescriptor:d];check(t!=nil,"texture allocation");return t;
    }
    Texture load(const char* name){
        NSString *path=ns("assets/"+std::string(name)+".png");
        auto url=[NSURL fileURLWithPath:path];
        auto src=CGImageSourceCreateWithURL((__bridge CFURLRef)url,nil);
        check(src!=nullptr,path.UTF8String);
        auto img=CGImageSourceCreateImageAtIndex(src,0,nil);
        check(img!=nullptr,"decode");
        int x=CGImageGetWidth(img),y=CGImageGetHeight(img);
        auto t=target(MTLPixelFormatRGBA8Unorm,x,y,MTLTextureUsageShaderRead,true,true);
        vector<unsigned char> data(4*x*y);
        auto space=CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
        auto ctx=CGBitmapContextCreate(data.data(),x,y,8,x*4,space,kCGImageAlphaPremultipliedLast|kCGBitmapByteOrder32Big);
        check(ctx!=nullptr,"bitmap");
        CGContextDrawImage(ctx,CGRectMake(0,0,x,y),img);
        [t replaceRegion:MTLRegionMake2D(0,0,x,y) mipmapLevel:0 withBytes:data.data() bytesPerRow:x*4];
        CGContextRelease(ctx);CGColorSpaceRelease(space);CGImageRelease(img);CFRelease(src);
        return t;
    }
    void wait(Command cb){
        [cb commit];[cb waitUntilCompleted];
        check(cb.status==MTLCommandBufferStatusCompleted,"GPU work",cb.error);
        stats+=cb.GPUEndTime-cb.GPUStartTime;
    }
    Renderer(int width,int height,int samples,float exposure):w(width),h(height),spp(samples),shutter(exposure){
        gpu=MTLCopyAllDevices().firstObject;
        check(gpu!=nil,"Metal GPU unavailable");
        fprintf(stderr,"%s • %d×%d • %d samples • %.1f° shutter\n",gpu.name.UTF8String,w,h,spp,360*shutter);
        queue=[gpu newCommandQueue];
        NSError *e=nil;
        NSString *src=[[NSString stringWithContentsOfFile:@"src/light.metal" encoding:NSUTF8StringEncoding error:&e]
          stringByAppendingString:[NSString stringWithContentsOfFile:@"src/optics.metal" encoding:NSUTF8StringEncoding error:&e]];
        check(src!=nil,"missing shaders",e);
        lib=[gpu newLibraryWithSource:src options:nil error:&e];
        check(lib!=nil,"shader compilation",e);
        solid=pipeline(@"vert",@"shade");occluder=pipeline(@"lightVert",@"shadeShadow",true);
        sky=pipeline(@"fullscreen",@"horizon");
        visibility=kernel(@"measure");integrator=kernel(@"integrate");optics=kernel(@"printFrame");blur=kernel(@"glow");
        MTLDepthStencilDescriptor *desc=[MTLDepthStencilDescriptor new];
        desc.depthWriteEnabled=YES;
        desc.depthCompareFunction=MTLCompareFunctionGreaterEqual;
        closer=[gpu newDepthStencilStateWithDescriptor:desc];
        desc.depthCompareFunction=MTLCompareFunctionLess;
        shadowTest=[gpu newDepthStencilStateWithDescriptor:desc];
        Command cb=[queue commandBuffer];
        auto blit=[cb blitCommandEncoder];
        const char* names[]={"pine","undergrowth","aspen","fir","bark","shoulder","asphalt","alpine","cabin","bedrock","duff","whitewood","gold"};
        for(int i=0;i<13;i++){
            assets[i]=load(names[i]);
            [blit generateMipmapsForTexture:assets[i]];
        }
        [blit endEncoding];wait(cb);
        auto rt=MTLTextureUsageShaderRead|MTLTextureUsageRenderTarget;
        auto rw=MTLTextureUsageShaderRead|MTLTextureUsageShaderWrite;
        shadow=target(MTLPixelFormatDepth32Float,16384,4096,rt);
        world=target(MTLPixelFormatRGBA16Float,w,h,rt);
        depth=target(MTLPixelFormatDepth32Float,w,h,rt);
        reflection=target(MTLPixelFormatRGBA16Float,w/2,h/2,rt);
        lakeDepth=target(MTLPixelFormatDepth32Float,w/2,h/2,rt);
        sum=target(MTLPixelFormatRGBA32Float,w,h,rw);
        for(int i=0;i<6;i++)glow[i]=target(MTLPixelFormatRGBA16Float,w>>(i+1),h>>(i+1),rw);
        finalImage=target(MTLPixelFormatRGBA16Unorm,w,h,MTLTextureUsageShaderWrite,true);
        meter=[gpu newBufferWithLength:256 options:MTLResourceStorageModeShared];
        earth.make();
        auto& m=earth.scene;
        vertices=[gpu newBufferWithBytes:m.vertices.data() length:m.vertices.size()*sizeof(Vert) options:MTLResourceStorageModeShared];
        indices=[gpu newBufferWithBytes:m.indices.data() length:m.indices.size()*4 options:MTLResourceStorageModeShared];
        transforms=[gpu newBufferWithLength:(earth.forest.size()+1)*sizeof(Instance) options:MTLResourceStorageModeShared];
        fprintf(stderr,"%zu vertices • %zu tree instances • %.0f MiB allocated\n",m.vertices.size(),earth.forest.size(),gpu.currentAllocatedSize/1048576.);
        m.vertices={};m.vertices.shrink_to_fit();m.indices={};m.indices.shrink_to_fit();
        Frame f=camera(0,w,h,0,1,0);
        @autoreleasepool{
            auto light=[queue commandBuffer];
            geometry(light,f,true); wait(light);
        }
    }
    void geometry(Command cb,const Frame& f,bool light){
        auto rp=[MTLRenderPassDescriptor renderPassDescriptor];
        bool mirror=f.light.w>0;
        rp.depthAttachment.texture=light?shadow:(mirror?lakeDepth:depth);
        rp.depthAttachment.clearDepth=light?1:0;rp.depthAttachment.loadAction=MTLLoadActionClear;
        rp.depthAttachment.storeAction=MTLStoreActionStore;
        if(!light){
            rp.colorAttachments[0].texture=mirror?reflection:world;rp.colorAttachments[0].loadAction=MTLLoadActionDontCare;
            rp.colorAttachments[0].storeAction=MTLStoreActionStore;
        }
        Render enc=[cb renderCommandEncoderWithDescriptor:rp];
        [enc setDepthStencilState:light?shadowTest:closer];
        [enc setRenderPipelineState:light?occluder:solid];
        [enc setVertexBuffer:vertices offset:0 atIndex:0];[enc setVertexBuffer:transforms offset:0 atIndex:1];
        [enc setVertexBytes:&f length:sizeof f atIndex:2];
        for(int i=0;i<(light?4:5);i++)[enc setFragmentTexture:assets[i] atIndex:i];
        [enc setFragmentTexture:assets[12] atIndex:8];
        if(!light){
            [enc setFragmentTexture:assets[11] atIndex:9];
            [enc setFragmentTexture:assets[10] atIndex:10];
            [enc setFragmentTexture:assets[9] atIndex:5];
            [enc setFragmentTexture:shadow atIndex:6];
            [enc setFragmentTexture:assets[7] atIndex:7];
            [enc setFragmentBytes:&f length:sizeof f atIndex:0];
        }
        auto* models=(Instance*)transforms.contents;
        models[0]={{0,0,0,1},{1,0,1,1},{1,1,1,0}};
        for(auto s:earth.sections){
            if(!light&&(s.z1<f.eye.z-48||s.z0>f.eye.z+s.range))continue;
            [enc drawIndexedPrimitives:MTLPrimitiveTypeTriangle indexCount:s.count indexType:MTLIndexTypeUInt32 indexBuffer:indices indexBufferOffset:4*s.first];
        }
        int n=1;
        for(int v=0;v<16;v++){
            auto a=earth.trees[v];int i=n;
            for(const auto& item:earth.forest){
                if(item.variant!=v)continue;
                auto p=item.inst.shift;
                float z=p.z-f.eye.z;
                if(!light&&(z < -12||z>836||fabs(p.x-f.eye.x)>1.65f*max(z,0.f)+13.f))continue;
                models[n++]=item.inst;
            }
            if(i!=n)[enc drawIndexedPrimitives:MTLPrimitiveTypeTriangle indexCount:a.count indexType:MTLIndexTypeUInt32
                indexBuffer:indices indexBufferOffset:a.first*4 instanceCount:n-i baseVertex:0 baseInstance:i];
        }
        if(!light){
            [enc setRenderPipelineState:sky];
            [enc drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];
        }
        [enc endEncoding];
    }
    Compute begin(Command cb,Kernel k,const Frame& f){
        Compute enc=[cb computeCommandEncoder];[enc setComputePipelineState:k];
        [enc setBytes:&f length:sizeof f atIndex:0];[enc setBuffer:meter offset:0 atIndex:1];return enc;
    }
    void dispatch(Compute enc,int width,int height){
        [enc dispatchThreads:MTLSizeMake(width,height,1) threadsPerThreadgroup:MTLSizeMake(16,16,1)];[enc endEncoding];
    }
    void render(int frame){
        double start=now();stats=0;
        Frame reference=camera((frame+.5)/fps,w,h,0,spp,frame);
        for(int n=0;n<spp;n++)@autoreleasepool {
            double t=(frame+.5+((n+.5)/spp-.5)*shutter)/fps;
            Frame f=camera(t,w,h,n,spp,frame);
            Command cb=[queue commandBuffer];
            // Reflect the entire camera basis across the altitude of the lake.
            // Every sample shares object transforms with its primary pass.
            Frame reflected=f;reflected.light.w=1;
            reflected.eye.y=-1.4f-f.eye.y;
            reflected.fw.y*=-1;reflected.up.y*=-1;reflected.rt.y*=-1;
            reflected.screen*=.5f;
            geometry(cb,reflected,false);
            geometry(cb,f,false);
            auto m=begin(cb,visibility,f); [m setTexture:depth atIndex:0];
            [m dispatchThreadgroups:MTLSizeMake(1,1,1) threadsPerThreadgroup:MTLSizeMake(256,1,1)];[m endEncoding];
            auto enc=begin(cb,integrator,f);
            Texture input[]={world,depth,assets[7],shadow,assets[6],assets[5],assets[8],sum,assets[10],reflection,lakeDepth};
            for(int i=0;i<11;i++)[enc setTexture:input[i] atIndex:i];
            dispatch(enc,w,h); wait(cb);
        }
        auto cb=[queue commandBuffer];Texture src=sum;
        for(auto target:glow){
            auto e=[cb computeCommandEncoder];[e setComputePipelineState:blur];
            [e setTexture:src atIndex:0];[e setTexture:target atIndex:1];
            dispatch(e,(int)target.width,(int)target.height);
            src=target;
        }
        auto e=begin(cb,optics,reference);
        [e setTexture:sum atIndex:0];
        for(int i=0;i<6;i++) [e setTexture:glow[i] atIndex:i+1];
        [e setTexture:finalImage atIndex:7];dispatch(e,w,h);
        wait(cb);
        fprintf(stderr,"frame %04d   t=%6.3f   sun %3.0f%%   GPU %.3f s   render %.3f s\n",frame,(frame+.5)/fps,100*((float*)meter.contents)[1],stats,now()-start);
    }
};
static void png(const std::string& path,const vector<uint16_t>& data,int w,int h){
    auto provider=CGDataProviderCreateWithData(NULL,data.data(),data.size()*2,NULL);
    auto srgb=CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    auto image=CGImageCreate(w,h,16,64,8*w,srgb,kCGBitmapByteOrder16Little|kCGImageAlphaLast,provider,NULL,false,kCGRenderingIntentDefault);
    check(image!=nil,"make CGImage");
    auto output=CGImageDestinationCreateWithURL((__bridge CFURLRef)[NSURL fileURLWithPath:ns(path)],CFSTR("public.png"),1,nil);
    check(output!=nil,"create png");CGImageDestinationAddImage(output,image,nil);
    check(CGImageDestinationFinalize(output),"write png");
    CFRelease(output);CGImageRelease(image);CGColorSpaceRelease(srgb);CGDataProviderRelease(provider);
}
int main(int argc,char **argv){@autoreleasepool{
    if(argc<7){
        fprintf(stderr,"Usage: %s width samples first count stride output-prefix [shutter-degrees]\nA .mov output encodes ProRes, otherwise numbered PNG stills.\n",argv[0]);return 2;
    }
    int w=atoi(argv[1]),h=w*5/12,spp=atoi(argv[2]),first=atoi(argv[3]),count=atoi(argv[4]),step=atoi(argv[5]);
    std::string prefix=argv[6];
    check(w>=384&&w<=7680&&w%24==0&&spp>0&&count>0&&step>0&&first>=0&&!prefix.empty(),"invalid settings");
    check(prefix.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_-.0123456789/")==std::string::npos,"unsupported output file name");
    double start=now();
    float shutter=argc>7?atof(argv[7])/360.:.5;
    check(shutter>=0 && shutter<=1, "shutter must be within 0 to 360 degrees");
    Renderer app(w,h,spp,shutter);
    bool movie=prefix.size()>4&&prefix.substr(prefix.size()-4)==".mov";
    FILE *stream=nullptr;
    if(movie){
        std::string cmd="ffmpeg -v error -nostdin -n -f rawvideo -pix_fmt rgba64le -s "+std::to_string(w)+"x"+std::to_string(h)+
          " -r 24 -i pipe:0 -vf scale=out_color_matrix=bt709:out_range=tv,format=yuv422p10le -threads 3 -c:v prores_aw -profile:v 3 -color_primaries bt709 -color_trc bt709 -colorspace bt709 -movflags +write_colr '"+prefix+"'";
        stream=popen(cmd.c_str(),"w"); check(stream!=nullptr,"ffmpeg");
    }
    vector<uint16_t> pixels(4*w*h);
    for(int i=0;i<count;i++)@autoreleasepool {
        int f=first+i*step;
        app.render(f);
        [app.finalImage getBytes:pixels.data() bytesPerRow:w*8 fromRegion:MTLRegionMake2D(0,0,w,h) mipmapLevel:0];
        // Inspect a regular grid before sending the frame to the encoder.
        // Every exposed pixel has a film base and an opaque alpha channel.
        int dark=0;
        for(int y=0;y<h;y+=8)for(int x=0;x<w;x+=8){
            const auto *c=&pixels[4*(y*w+x)];
            if(c[3]!=65535 || (c[0]+c[1]+c[2])<36)dark++;
        }
        check(dark<4,"non-finite or incomplete GPU readback");
        if(movie)check(fwrite(pixels.data(),2,pixels.size(),stream)==pixels.size(),"stream frame");
        else {char name[30];snprintf(name,sizeof name,"%04d.png",f);png(prefix+name,pixels,w,h);}
    }
    if(stream)check(pclose(stream)==0,"ffmpeg exit");
    fprintf(stderr,"Finished in %.1f s.\n",now()-start);
    return 0;
}}
