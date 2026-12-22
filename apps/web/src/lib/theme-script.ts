// Module sans "use client" : la constante doit rester une chaîne côté serveur.
export const THEME_KEY = "taskora-theme";

/**
 * Appliqué avant le premier affichage, depuis le <head> rendu par le serveur :
 * pas d'éclair blanc en thème sombre.
 */
export const THEME_SCRIPT = `(function(){try{var c=localStorage.getItem("${THEME_KEY}")||"system";var d=c==="dark"||(c==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);var e=document.documentElement;e.classList.toggle("dark",d);e.style.colorScheme=d?"dark":"light"}catch(_){}})();`;

/**
 * Entrées au défilement (voir RevealOnScroll) : la classe « js » posée avant
 * l'affichage met en attente les animations des sections marquées
 * data-reveal. Si le composant qui les déclenche ne démarre pas dans les
 * quatre secondes, la classe est retirée : rien ne reste caché.
 */
export const REVEAL_SCRIPT = `(function(){var e=document.documentElement;e.classList.add("js");setTimeout(function(){if(!window.__taskoraReveal)e.classList.remove("js")},4000)})();`;
