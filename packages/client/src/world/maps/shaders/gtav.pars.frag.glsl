uniform float atlasSide;
uniform float atlasPadding;
varying float atlasId;

#ifdef MAP_BACKGROUND
uniform sampler2D coverage;
varying vec2 tileUV;
#endif
