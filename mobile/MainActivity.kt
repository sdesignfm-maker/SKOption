// Optional native reference only. FLAG_SECURE requests capture restrictions
// on supported Android devices. This is separate from the web portal.
// This works for a Flutter app as written. In a native app, extend
// AppCompatActivity instead of FlutterActivity and call setContentView as usual.
package com.example.yourapp // change to your package name

import android.os.Bundle
import android.view.WindowManager
import io.flutter.embedding.android.FlutterActivity

class MainActivity : FlutterActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        window.setFlags(
            WindowManager.LayoutParams.FLAG_SECURE,
            WindowManager.LayoutParams.FLAG_SECURE
        )
        super.onCreate(savedInstanceState)
    }
}
