/**
 * The final photographic grade: tone mapping, colour, vignette, grain and the effects
 * the game drives (slow-motion tint, damage red, high contrast).
 */
import * as THREE from 'three';

export const GRADE = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    time: { value: 0 },
    flash: { value: 0 },
    sat: { value: 0.85 },
    hc: { value: 0 },
    letterbox: { value: 0 },
    aberr: { value: 0.0012 },
    grain: { value: 0.055 },
    fade: { value: 0 },
    red: { value: 0 },
    aspect: { value: 1.7 },
    blur: { value: 0 },
    /** 0 on the cheaper tiers: skips the 14-tap light streaks and the colour fringe */
    rich: { value: 1 },
    /** the grade does the tone mapping itself (it used to be a separate full-screen pass) */
    exposure: { value: 1.36 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float time, flash, sat, hc, letterbox, aberr, grain, fade, red, aspect, blur, rich, exposure;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + time*7.0) * 43758.5453); }
    // three.js ACES filmic + sRGB, the same maths its OutputPass ran as a pass of its own
    vec3 dhFit(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
    vec3 dhDisplay(vec3 c){
      const mat3 inM = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
      const mat3 outM = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
      c = clamp(outM * dhFit(inM * (c * exposure / 0.6)), 0.0, 1.0);
      return mix(pow(c, vec3(0.41666)) * 1.055 - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
    }
    // a cheap one-channel version, only to find the brightest pixels for the streaks
    float dhDisplay1(float x){ x *= exposure / 0.6; float t = clamp((x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.4329510) + 0.238081), 0.0, 1.0); return pow(t, 0.41666) * 1.055 - 0.055; }
    void main(){
      vec2 d = vUv - 0.5;
      float r2 = dot(d, d);
      vec2 off = d * aberr * (0.4 + r2 * 3.0);
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      if (rich > 0.5) c = vec3(texture2D(tDiffuse, vUv + off).r, c.g, texture2D(tDiffuse, vUv - off).b);
      // radial speed blur, strongest at the edges (racing-game rush)
      if (blur > 0.01) {
        vec3 acc = c;
        float edge = smoothstep(0.05, 0.6, length(d * vec2(aspect, 1.0)));
        for (int i = 1; i <= 8; i++) {
          acc += texture2D(tDiffuse, vUv - d * float(i) * 0.012 * blur * edge).rgb;
        }
        c = acc / 9.0;
      }
      c = dhDisplay(c);
      // anamorphic streaks from the brightest pixels
      vec3 streak = vec3(0.0);
      if (rich > 0.5) for (int i = 1; i <= 7; i++) {
        float o = float(i * i) * 0.0058;
        float a = dhDisplay1(dot(texture2D(tDiffuse, vUv + vec2(o, 0.0)).rgb, vec3(0.3333)));
        float b = dhDisplay1(dot(texture2D(tDiffuse, vUv - vec2(o, 0.0)).rgb, vec3(0.3333)));
        vec3 br = vec3(max(a - 0.74, 0.0) + max(b - 0.74, 0.0));
        streak += br * (1.0 - float(i) / 8.0) * 2.0;
      }
      c += dot(streak, vec3(0.33)) * vec3(0.3, 0.55, 1.0) * 0.2;
      // bleach bypass: overlay the image with its own luminance
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      vec3 lum = vec3(l);
      vec3 ov = mix(2.0 * c * lum, 1.0 - 2.0 * (1.0 - c) * (1.0 - lum), step(0.5, lum));
      c = mix(c, ov, 0.2);
      // split toning: teal shadows, warm highlights
      l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c += vec3(-0.035, 0.014, 0.06) * (1.0 - smoothstep(0.0, 0.5, l));
      c += vec3(0.05, 0.022, -0.025) * smoothstep(0.45, 1.0, l);
      // contrast curve with crushed blacks
      c = clamp(c, 0.0, 1.0);
      c = smoothstep(0.012, 1.0, c) * 0.55 + c * 0.45;
      c = pow(c, vec3(1.12));
      c = c * 0.965 + vec3(0.012, 0.016, 0.02);
      // desaturate (lower when busted)
      l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float beacon = smoothstep(0.08, 0.3, c.r - max(c.g, c.b));
      c = mix(vec3(l), c, mix(sat, 1.15, beacon));
      // high contrast: the city goes grey and dim so the bold markers on top stand out (police lights stay red)
      c = mix(c, vec3(l) * 0.62, hc * 0.9 * (1.0 - beacon));
      c = mix(c, vec3(l, l * 0.25, l * 0.2) * 1.4, red);
      c += flash * (0.25 + l) * vec3(0.75, 0.82, 1.0);
      vec2 vd = d * vec2(aspect / 1.6, 1.0);
      c *= 1.0 - smoothstep(0.25, 1.0, length(vd)) * 0.68;
      c += (hash(vUv * vec2(1920.0, 1080.0)) - 0.5) * grain;
      c = mix(c, vec3(0.0), fade);
      // letterbox to 2.39:1
      float bar = letterbox * max(0.0, 0.5 - (1.0 / 2.39) * aspect * 0.5);
      if (vUv.y < bar || vUv.y > 1.0 - bar) c = vec3(0.0);
      gl_FragColor = vec4(c, 1.0);
    }`,
};
