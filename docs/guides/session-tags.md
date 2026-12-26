# Etiquetas de sesiones guardadas

La etiqueta **Browser exited** se oculta junto a cada sesión en la lista y en el detalle. El marcador interno `browserExit` se conserva: el guardado al salir, su límite de copias, la restauración y el filtro de autoguardados siguen funcionando igual. No hace falta borrar ese marcador de las sesiones existentes.

## Quitar `Jormungandr` de las sesiones existentes

Abre el popup de Tab Session Manager, haz clic derecho dentro, elige **Inspeccionar** y abre la pestaña **Consola**. Mantén abierta la misma consola para los dos pasos. El script compara la etiqueta exacta, distingue mayúsculas y no borra sesiones ni cierra pestañas.

### 1. Vista previa (dry run)

Pega este bloque. Sin argumentos, `quitarJormungandr()` solo lee y muestra las sesiones afectadas.

```js
async function quitarJormungandr(cantidadEsperada) {
  const tag = "Jormungandr";
  const runtime = (globalThis.browser ?? globalThis.chrome)?.runtime;
  if (!runtime?.id) throw new Error("Abre la consola del popup de Tab Session Manager.");

  const enviar = datos => runtime.sendMessage(datos);
  const listar = async () => {
    const sesiones = await enviar({ message: "getSessions", needKeys: ["id", "name", "tag"] });
    if (!Array.isArray(sesiones)) throw new Error("No se pudieron cargar las sesiones.");
    return sesiones;
  };
  const conTag = sesiones => sesiones.filter(sesion => sesion.tag?.includes(tag));
  const sesiones = await listar();
  const afectadas = conTag(sesiones);

  if (cantidadEsperada === undefined) {
    console.table(afectadas.map(({ id, name }) => ({ id, sesión: name })));
    console.info(
      `${afectadas.length} de ${sesiones.length} sesiones coinciden. No se cambió nada.`
    );
    return;
  }
  if (afectadas.length !== cantidadEsperada) {
    throw new Error(
      `Ahora coinciden ${afectadas.length}; repite la vista previa. No se cambió nada.`
    );
  }

  for (const { id } of afectadas) {
    await enviar({ message: "removeTag", id, tag });
  }

  const restantes = conTag(await listar()).length;
  if (restantes) throw new Error(`Todavía quedan ${restantes} sesiones con «${tag}».`);
  console.info(`Verificado: ninguna sesión conserva «${tag}».`);
}

await quitarJormungandr();
```

### 2. Aplicar el borrado

Exporta las sesiones a un JSON antes de aplicar. En la misma consola, sustituye `79` por el número **de coincidencias** de tu vista previa (no el total de sesiones):

```js
await quitarJormungandr(79);
```

Si algún envío falla, repite primero la vista previa: los cambios anteriores al fallo pueden haberse guardado. Si aparece `Session storage quota bytes exceeded` en `undo.js` pero la comprobación final confirma que quedan cero coincidencias, el borrado sí se guardó; lo que no se guardó completo fue el historial de **Deshacer**. Para recuperar el lote, conserva el JSON exportado.
