#import <Foundation/Foundation.h>
#import <Metal/Metal.h>
int main(){@autoreleasepool{
NSLog(@"all: %@",MTLCopyAllDevices()); id<MTLDevice> d=MTLCreateSystemDefaultDevice() ?: MTLCopyAllDevices().firstObject;
if(!d){fprintf(stderr,"NO DEVICE\n"); return 1;}
NSLog(@"%@ %.1fG",d.name, d.recommendedMaxWorkingSetSize/1e9); NSError *e=nil;
id<MTLLibrary> lib=[d newLibraryWithSource:@"#include <metal_stdlib>\nusing namespace metal; kernel void test(device float *a [[buffer(0)]], uint i [[thread_position_in_grid]]){a[i] = 2.0f*i;}" options:nil error:&e];
if(!lib){NSLog(@"%@",e);return 2;} id<MTLComputePipelineState> ps=[d newComputePipelineStateWithFunction:[lib newFunctionWithName:@"test"] error:&e]; id<MTLBuffer> buf=[d newBufferWithLength:256 options:MTLResourceStorageModeShared]; auto q=[d newCommandQueue]; auto c=[q commandBuffer]; auto en=[c computeCommandEncoder]; [en setComputePipelineState:ps]; [en setBuffer:buf offset:0 atIndex:0]; [en dispatchThreads:MTLSizeMake(64,1,1) threadsPerThreadgroup:MTLSizeMake(32,1,1)]; [en endEncoding];[c commit];[c waitUntilCompleted];NSLog(@"result=%f %@",((float*)buf.contents)[51],c.error);return 0;}}
