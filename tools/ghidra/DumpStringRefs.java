// Ghidra headless script: for every function, list the string literals it references; decompile the
// functions that reference any of the marker strings. Output: <outdir>/refs.tsv and <outdir>/fn_<addr>.c
// Usage: analyzeHeadless <proj> <name> -import midgard.dll -postScript DumpStringRefs.java <outdir> weak_bonus,ULTRA_CRIT_BONUS
import ghidra.app.script.GhidraScript;
import ghidra.app.decompiler.*;
import ghidra.program.model.listing.*;
import ghidra.program.model.symbol.*;
import ghidra.program.model.data.StringDataInstance;
import java.io.*;
import java.util.*;

public class DumpStringRefs extends GhidraScript {
    @Override
    public void run() throws Exception {
        String[] args = getScriptArgs();
        File out = new File(args[0]);
        out.mkdirs();
        Set<String> markers = new HashSet<>(Arrays.asList(args[1].split(",")));
        Map<Function, TreeSet<String>> byFn = new HashMap<>();
        Listing listing = currentProgram.getListing();
        ReferenceManager rm = currentProgram.getReferenceManager();
        for (Data d : listing.getDefinedData(true)) {
            if (!StringDataInstance.isString(d)) continue;
            String s = StringDataInstance.getStringDataInstance(d).getStringValue();
            if (s == null || s.length() < 2 || s.length() > 80) continue;
            for (Reference r : rm.getReferencesTo(d.getAddress())) {
                Function f = getFunctionContaining(r.getFromAddress());
                if (f != null) byFn.computeIfAbsent(f, k -> new TreeSet<>()).add(s);
            }
        }
        DecompInterface dec = new DecompInterface();
        dec.openProgram(currentProgram);
        try (PrintWriter w = new PrintWriter(new FileWriter(new File(out, "refs.tsv")))) {
            for (Map.Entry<Function, TreeSet<String>> e : byFn.entrySet()) {
                Function f = e.getKey();
                w.println(f.getEntryPoint() + "\t" + f.getName() + "\t" + f.getBody().getNumAddresses() + "\t" + String.join("|", e.getValue()));
                boolean hit = false;
                for (String m : markers) if (e.getValue().contains(m)) hit = true;
                if (!hit) continue;
                DecompileResults res = dec.decompileFunction(f, 300, monitor);
                if (res.decompileCompleted()) {
                    try (PrintWriter c = new PrintWriter(new FileWriter(new File(out, "fn_" + f.getEntryPoint() + ".c")))) {
                        c.println(res.getDecompiledFunction().getC());
                    }
                }
            }
        }
        dec.dispose();
        println("functions with strings: " + byFn.size());
    }
}
