// Ghidra headless script: decompile the functions at the given addresses (and, with "+callees", their direct callees).
// Usage: analyzeHeadless <proj> midgard -process midgard.dll -noanalysis -postScript DecompileAt.java <outdir> 1800016f0,180012340[,+callees]
import ghidra.app.script.GhidraScript;
import ghidra.app.decompiler.*;
import ghidra.program.model.listing.*;
import java.io.*;
import java.util.*;

public class DecompileAt extends GhidraScript {
    @Override
    public void run() throws Exception {
        String[] args = getScriptArgs();
        File out = new File(args[0]);
        out.mkdirs();
        boolean callees = args[1].contains("+callees");
        DecompInterface dec = new DecompInterface();
        dec.openProgram(currentProgram);
        Set<Function> todo = new LinkedHashSet<>();
        for (String a : args[1].replace("+callees", "").split(",")) {
            if (a.isBlank()) continue;
            Function f = getFunctionAt(toAddr(a.trim()));
            if (f == null) f = getFunctionContaining(toAddr(a.trim()));
            if (f != null) {
                todo.add(f);
                if (callees) todo.addAll(f.getCalledFunctions(monitor));
            }
        }
        for (Function f : todo) {
            DecompileResults r = dec.decompileFunction(f, 600, monitor);
            if (!r.decompileCompleted()) continue;
            try (PrintWriter w = new PrintWriter(new FileWriter(new File(out, "fn_" + f.getEntryPoint() + ".c")))) {
                w.println("// size " + f.getBody().getNumAddresses());
                w.println(r.getDecompiledFunction().getC());
            }
        }
        dec.dispose();
        println("decompiled " + todo.size());
    }
}
