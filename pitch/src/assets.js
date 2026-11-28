// Every picture in the film is a file under pitch/assets. Asking for one that
// is not there fails loudly instead of leaving a hole on screen.
const files = import.meta.glob("../assets/**/*.{png,jpg,jpeg}", {
  eager: true,
  query: "?url",
  import: "default",
});

export function asset(path) {
  const url = files["../assets/" + path];
  if (!url) throw new Error("Missing picture: assets/" + path);
  return url;
}
