// Génère les grilles hors du fil principal : l'interface reste fluide pendant la recherche.
importScripts('engine.js');

self.onmessage = e => {
  const { level } = e.data;
  self.postMessage(self.SudokuEngine.generate(level, 20000));
};
