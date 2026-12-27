package com.contacts.manager

import android.app.Application
import com.google.firebase.FirebaseApp
import com.contacts.manager.sync.SilentSyncWorker

class ContactsApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        if (FirebaseApp.getApps(this).isEmpty()) {
            try {
                FirebaseApp.initializeApp(this)
            } catch (_: Exception) {
                // Handled gracefully if google-services.json has not yet been placed
            }
        }
        // Schedule silent background sync on startup & periodic refresh whenever network is connected
        SilentSyncWorker.enqueue(this)
        SilentSyncWorker.enqueuePeriodic(this)
    }
}
