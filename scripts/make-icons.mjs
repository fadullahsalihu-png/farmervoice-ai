import sharp from "sharp";

const sizes = [
  [192, "icons/icon-192.png"],
  [512, "icons/icon-512.png"],
  [512, "icons/icon-maskable-512.png"]
];

await Promise.all(sizes.map(([size, destination]) => sharp("icons/icon.svg")
  .resize(size, size)
  .png()
  .toFile(destination)));

console.log("Generated PWA icons.");
