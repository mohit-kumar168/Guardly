package com.guardly.child;

import android.app.Activity;
import android.app.Instrumentation;
import android.app.admin.DevicePolicyManager;
import android.content.Context;
import android.os.Bundle;
import org.json.JSONObject;

public final class ManagedBlockingInstrumentation extends Instrumentation {
    private static final String FIXTURE = "com.guardly.testfixture";
    private boolean block;

    @Override
    public void onCreate(Bundle args) {
        super.onCreate(args);
        block = "block".equals(args.getString("operation"));
        start();
    }

    @Override
    public void onStart() {
        Bundle result = new Bundle();
        try {
            Context context = getTargetContext();
            DevicePolicyManager manager = context.getSystemService(DevicePolicyManager.class);
            if (!manager.isDeviceOwnerApp(context.getPackageName())) {
                throw new AssertionError("Guardly is not the Device Owner");
            }

            String rules = block ? "[{\"pkg\":\"" + FIXTURE + "\",\"action\":\"BLOCK\"}]" : "[]";
            JSONObject policy = new JSONObject(
                "{\"payload\":{\"appsMode\":\"DENYLIST\",\"appRules\":" + rules + "}}"
            );
            // Invoke the existing native implementation without adding a test API to the app.
            Class<?> type = Class.forName("com.guardly.protection.ManagedAppBlocking", true, context.getClassLoader());
            Object blocker = type.getDeclaredConstructor(Context.class).newInstance(context);
            Object warnings = type.getMethod("apply", JSONObject.class).invoke(blocker, policy);
            if (!java.util.Collections.emptyList().equals(warnings)) {
                throw new AssertionError("Managed policy warnings: " + warnings);
            }
            if (context.getPackageManager().isPackageSuspended(FIXTURE) != block) {
                throw new AssertionError("Android did not report the expected package suspension state");
            }
            result.putString("stream", block ? "GUARDLY_BLOCK_OK\n" : "GUARDLY_UNBLOCK_OK\n");
            finish(Activity.RESULT_OK, result);
        } catch (Throwable error) {
            result.putString("stream", android.util.Log.getStackTraceString(error));
            finish(Activity.RESULT_CANCELED, result);
        }
    }
}
