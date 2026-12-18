// Module sans "use client" : la constante doit rester une chaîne côté serveur.
export const THEME_KEY = "taskora-theme";

/**
 * Appliqué avant le premier affichage, depuis le <head> rendu par le serveur :
 * pas d'éclair blanc en thème sombre.
 */
export const THEME_SCRIPT = `(function(){try{var c=localStorage.getItem("${THEME_KEY}")||"system";var d=c==="dark"||(c==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);var e=document.documentElement;e.classList.toggle("dark",d);e.style.colorScheme=d?"dark":"light"}catch(_){}})();`;

