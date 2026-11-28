// Starts Z64K in the same process and, when it ends (debug cartridge $D7FF or -limitcycles, both via System.exit),
// writes the VRAM (first int[65536] field) to Z64K_VRAM and the frame of the VDC (field "pixels" of mos.videochip.vdc.MOS8563*) to Z64K_VDCRAW: a text header line
// "w h" followed by the pixels as little-endian 32-bit ARGB. Z64K's own -exitscreenshot only saves the VIC-II
// screen of the C128. The VDC object is found by a search over the object graph from config.ConfigManager.
// Same model as vdc-basic test/z64k/Z64KRun.java (reflection on Z64K internals, tested with the jar of 2026-11).
import java.io.*;
import java.lang.reflect.*;
import java.nio.*;
import java.util.*;

public class Z64KShot {
  static Object find(Object root) throws Exception {
    IdentityHashMap<Object, Boolean> seen = new IdentityHashMap<>();
    ArrayDeque<Object[]> q = new ArrayDeque<>();
    q.add(new Object[] { root, 0 });
    while (!q.isEmpty()) {
      Object[] e = q.poll();
      Object o = e[0]; int d = (Integer) e[1];
      if (o == null || seen.containsKey(o)) continue;
      seen.put(o, true);
      Class<?> c = o.getClass();
      if (c.getName().startsWith("mos.videochip.vdc.MOS8563") && !c.getName().contains("$")) return o;
      if (d > 12 || c.getName().startsWith("java.lang.") && !(o instanceof Object[])) continue;
      if (c.isArray()) {
        if (!c.getComponentType().isPrimitive()) for (Object x : (Object[]) o) q.add(new Object[] { x, d + 1 });
        continue;
      }
      if (o instanceof Map) { for (Object x : ((Map<?, ?>) o).values()) q.add(new Object[] { x, d + 1 }); continue; }
      if (o instanceof Collection) { for (Object x : (Collection<?>) o) q.add(new Object[] { x, d + 1 }); continue; }
      if (c.getName().startsWith("java.") || c.getName().startsWith("javax.") || c.getName().startsWith("sun.")) continue;
      for (Class<?> k = c; k != null && k != Object.class; k = k.getSuperclass())
        for (Field f : k.getDeclaredFields()) {
          if (Modifier.isStatic(f.getModifiers()) || f.getType().isPrimitive()) continue;
          try { f.setAccessible(true); q.add(new Object[] { f.get(o), d + 1 }); } catch (Throwable t) { }
        }
    }
    return null;
  }

  public static void main(String[] a) throws Throwable {
    final String out = System.getenv("Z64K_VDCRAW");
    Method m = Class.forName("portal.Z64K").getDeclaredMethod("main", String[].class);
    m.setAccessible(true);
    Runtime.getRuntime().addShutdownHook(new Thread(() -> {
      try {
        Object cm = Class.forName("config.ConfigManager").getMethod("getInstance").invoke(null);
        Object vdc = find(cm);
        if (vdc == null) { System.out.println("Z64KShot: no MOS8563 found"); return; }
        Map<String, Object> ints = new TreeMap<>();
        int[] px = null, vram = null;
        String vname = null;
        for (Class<?> k = vdc.getClass(); k != null && k != Object.class; k = k.getSuperclass())
          for (Field f : k.getDeclaredFields()) {
            if (Modifier.isStatic(f.getModifiers())) continue;
            f.setAccessible(true);
            if (f.getType() == int.class || f.getType() == boolean.class) ints.put(f.getName(), f.get(vdc));
            if (f.getName().equals("pixels") && f.getType() == int[].class) px = (int[]) f.get(vdc);
            Object v = f.get(vdc);
            if (v instanceof int[] && ((int[]) v).length == 65536 && vram == null) { vram = (int[]) v; vname = f.getName(); }
          }
        System.out.println("Z64KShot: " + vdc.getClass().getName() + " fields " + ints);
        if (px == null) { System.out.println("Z64KShot: no pixels field"); return; }
        System.out.println("Z64KShot: pixels " + px.length + ", VRAM field " + vname);
        String vout = System.getenv("Z64K_VRAM");
        if (vout != null && vram != null) {
          byte[] b = new byte[65536];
          for (int i = 0; i < 65536; i++) b[i] = (byte) vram[i];
          try (FileOutputStream fo = new FileOutputStream(vout)) { fo.write(b); }
          System.out.println("Z64KShot: VRAM written " + vout);
        }
        if (out != null) {
          ByteBuffer b = ByteBuffer.allocate(px.length * 4).order(ByteOrder.LITTLE_ENDIAN);
          for (int v : px) b.putInt(v);
          try (FileOutputStream fo = new FileOutputStream(out)) { fo.write(b.array()); }
          System.out.println("Z64KShot: written " + out);
        }
      } catch (Throwable t) { System.out.println("Z64KShot: failed: " + t); t.printStackTrace(System.out); }
    }));
    try { m.invoke(null, (Object) a); } catch (InvocationTargetException e) { throw e.getCause(); }
  }
}
