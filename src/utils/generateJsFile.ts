export function generateJsObject(data: Record<string, string>): string {
  const lines = Object.entries(data).map(([key, value]) => {
    // Computed syntax preserves __proto__ as an own key instead of a prototype setter.
    const property = key === '__proto__' ? '["__proto__"]'
      : /^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key);
    const literal = JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
    return `  ${property}: ${literal},`;
  });
  return `{\n${lines.join('\n')}\n}`;
}

export default function generateJsFile(data: Record<string, string>): string {
  return `export default ${generateJsObject(data)};\n`;
}
