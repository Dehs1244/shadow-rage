#ifdef MAP_BACKGROUND
if (texture2D(coverage, tileUV).r > 0.5) 
    discard;
#endif

vec2 cell = vec2(mod(atlasId, atlasSide), floor(atlasId / atlasSide));
vec2 coord = vec2(vMapUv.x, -vMapUv.y);
float span = (1.0 - 2.0 * atlasPadding) / atlasSide;
vec2 atlasUV = (cell + atlasPadding) / atlasSide + fract(coord) * span;

diffuseColor *= textureGrad(map, atlasUV, dFdx(coord) * span, dFdy(coord) * span);
