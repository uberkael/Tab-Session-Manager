# Restauración de sesiones grandes

Cada restauración crea las pestañas en orden de índice, esperando la confirmación de cada creación antes de solicitar la siguiente. La siguiente ventana se abre cuando termina la creación de las pestañas de la anterior.

No se añaden pausas artificiales. La espera configurada para Tree Style Tab se conserva.

| Comportamiento      | Alcance                                                                          |
| ------------------- | -------------------------------------------------------------------------------- |
| Creación secuencial | Una solicitud de creación de pestaña pendiente por restauración                  |
| Finalización        | `openSession` espera la creación de todas sus pestañas                           |
| Error de creación   | Intenta la alternativa existente; si también falla, registra el error y continúa |
| Lazy loading        | Conserva el comportamiento existente y no espera la carga completa de los sitios |

La creación secuencial reduce las ráfagas de solicitudes, pero no garantiza evitar cierres por falta de memoria. Tampoco serializa dos restauraciones solicitadas por separado.

## Prueba automatizada

Desde la raíz del repositorio:

```sh
node --experimental-vm-modules --test src/background/open.test.cjs
```

La prueba utiliza una API del navegador simulada. No mide el consumo de memoria ni reproduce un cierre real de Chrome.

## Verificación en Chrome

1. Guarda una copia de la sesión antes de probar.
2. Compila y carga la extensión siguiendo el [README](../../README.md#developing).
3. Restaura una sesión de más de 500 pestañas, primero en una ventana y después repartidas entre varias.
4. Comprueba el número y orden de las pestañas, la pestaña activa y los grupos si están habilitados.
5. Repite con lazy loading activado y desactivado, sin lanzar otra restauración mientras la anterior sigue en curso.

Si el navegador sigue cerrándose, habrá que medir el consumo de memoria y evaluar descansos entre bloques. La confirmación de creación de una pestaña no significa que su página haya terminado de cargar.
