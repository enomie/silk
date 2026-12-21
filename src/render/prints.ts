export interface Print {
  name: string;
  url: string;
}

/** All prints in prints/; new files show up in the dropdown automatically. */
const files = import.meta.glob<string>('../../prints/*.{jpg,jpeg,png,webp,avif,gif,JPG,JPEG,PNG,WEBP}', {
  eager: true,
  query: '?url',
  import: 'default',
});

/** `seidentuch-les-femmes-gruen-nb.jpg` becomes `Les femmes gruen`. */
function printName(path: string): string {
  const name = path
    .slice(path.lastIndexOf('/') + 1)
    .replace(/\.\w+$/, '')
    .replace(/^seidentuch[-_ ]+|[-_ ]+nb$/gi, '')
    .replace(/[-_]+/g, ' ');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export const PRINTS: Print[] = Object.entries(files)
  .map(([path, url]) => ({ name: printName(path), url }))
  .sort((a, b) => a.name.localeCompare(b.name, 'en'));
