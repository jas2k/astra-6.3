#import <Metal/Metal.h>
#import <Foundation/Foundation.h>
int main(){@autoreleasepool{
id<MTLDevice> d=MTLCopyAllDevices().firstObject;
if(!d){fprintf(stderr,"NO DEVICE\n"); return 1;}
NSError *e=nil; NSString *src=[[NSString stringWithContentsOfFile:@"src/light.metal" encoding:NSUTF8StringEncoding error:&e] stringByAppendingString:[NSString stringWithContentsOfFile:@"src/optics.metal" encoding:NSUTF8StringEncoding error:&e]];
id<MTLLibrary> lib=[d newLibraryWithSource:src options:nil error:&e];
if(e)NSLog(@"%@",e);if(!lib)return 2; NSLog(@"%@ %@",d.name,lib.functionNames);return 0;}}
