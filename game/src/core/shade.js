/**
 * Shared shading hooks. الفراسة desaturates the whole world through ONE uniform:
 *   - built-in materials: G.shade.patch(material)  (the asset loader patches every GLB material)
 *   - custom ShaderMaterials: add `uFirasa: G.shade.uFirasa` to uniforms, prepend SHADE_PARS_FRAGMENT to the fragment
 *     shader and put SHADE_FRAGMENT as the LAST statement of main() (after tone mapping, colour space and fog).
 * Clue glows / markers must NOT include it (they stay saturated).
 */
export const SHADE_PARS_FRAGMENT = 'uniform float uFirasa;\n';
export const SHADE_FRAGMENT = `
  { float hsL = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(hsL), 0.65 * uFirasa) * (1.0 - 0.12 * uFirasa); }
`;

// In the thickest dust the follow camera sits several metres behind the player.
// Preserve detail in that foreground and reach the original extinction at the visibility limit.
export const WEATHER_FOG_FRAGMENT = `
#if defined(USE_FOG) && defined(FOG_EXP2)
  float opticalDepth = fogDensity * vFogDepth;
  if (fogDensity > 0.035) {
    float nearDust = smoothstep(0.035, 0.14, fogDensity) * (1.0 - smoothstep(0.55, 1.98, opticalDepth));
    opticalDepth *= 1.0 - 0.45 * nearDust;
  }
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 1.0 - exp(-opticalDepth * opticalDepth));
#else
  #include <fog_fragment>
#endif
`;

export function createShade() {
  const uFirasa = { value: 0 };
  const noImpact = { value: [0, 0, 0, 0] };
  /** Patch a built-in material (Lambert/Basic/Standard/Points/Sprite) in place. Idempotent. */
  function patch(mat) {
    if (!mat || mat.userData.hsShade || mat.isShaderMaterial) return mat;
    mat.userData.hsShade = true;
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
      if (prev) prev.call(mat, shader, renderer);
      // All skinned GLB characters share the Lambert program and its post-skin view position.
      if (shader.skinning && mat.isMeshLambertMaterial) {
        shader.uniforms.uImpactPatch = mat.userData.hsImpact || noImpact;
        shader.fragmentShader = 'uniform vec4 uImpactPatch;\n' + shader.fragmentShader.replace('#include <emissivemap_fragment>', `
          #include <emissivemap_fragment>
          if (uImpactPatch.w > 0.0 && emissive.r > 0.0) {
            vec3 center = (viewMatrix * vec4(uImpactPatch.xyz, 1.0)).xyz;
            float radius = length(-vViewPosition - center) / uImpactPatch.w;
            totalEmissiveRadiance *= 1.0 - smoothstep(0.16, 1.0, radius);
          }`);
      }
      shader.uniforms.uFirasa = uFirasa;
      shader.fragmentShader = SHADE_PARS_FRAGMENT + shader.fragmentShader
        .replace('#include <fog_fragment>', WEATHER_FOG_FRAGMENT)
        .replace('#include <dithering_fragment>', SHADE_FRAGMENT + '#include <dithering_fragment>');
    };
    const prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : null;
    mat.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|hs-shade';
    mat.needsUpdate = true;
    return mat;
  }
  return { uFirasa, patch };
}
