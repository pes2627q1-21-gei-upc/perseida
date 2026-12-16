---
titol: "TG-95: l'avís del canvi d'idioma es quedava a la pantalla i tapava contingut"
tipus: error-testing
estat: corregit
data: "2026-12-05"
us: ["TG-95", "TG-92"]
font: "Review de reviewer-arquitectura sobre la branca de TG-95 (05/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/features/language/components/LanguageMenu.test.tsx (regió viva oculta a la web; cap text del canvi a iOS ni Android i una sola crida a announceForAccessibility)"
commit: "3ed38b6a"
llico: cap
etiquetes: [error-testing, frontend, accessibilitat]
---

# TG-95: l'avís del canvi d'idioma es quedava a la pantalla i tapava contingut

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Per anunciar el canvi d'idioma a la web (`announceForAccessibility` no fa res a react-native-web 0.21.4), el `LanguageMenu` va passar a mostrar el missatge «Idioma canviat a …» en una bombolla de vidre que només desapareixia en tornar a prémer el botó. Sortia a totes les plataformes, també al perfil, damunt del contingut i rebent els tocs. A més, un contenidor buid sempre muntat afegia una franja que interceptava tocs sota el botó.

## Causa

La regió viva es va fer visible amb l'estil dels altres estats («Desant...», error) i es va muntar a totes les plataformes, quan només calia a la web i només per al lector de pantalla. Els tests comprovaven que el text era a la regió viva, però no que no es veiés.

## Correcció

La regió viva només es munta a la web i és visualment oculta (`position: 'absolute'`, 1 × 1 px, `overflow: 'hidden'`, `pointerEvents="none"`). A iOS i Android, només `announceForAccessibility`. El contenidor dels estats visibles només es munta quan n'hi ha. Decisió de Raquel (05/12/2026).

## Test de regressió

`LanguageMenu.test.tsx`: a la web, el text del canvi és dins d'una regió `polite` amb l'estil ocult; a iOS i Android, el text no és a la pantalla i l'anunci es fa un sol cop.

## Lliçó

Cap: la guia d'accessibilitat ja distingeix entre missatges per al lector i missatges visibles; va ser una omissió puntual.
