<?php
/**
 * Plugin Name: VSS push notifications
 * Description: Tells the Västra Sidan app when a news post, chronicle or membership is published, and asks it every ten minutes to send its trip reminders.
 *
 * A must-use plugin: copy it to wp-content/mu-plugins/vss-push.php (see "Push notifications rollout"
 * in deploy/README.md). It is hooks only; the "Skicka notis" field is an ACF field, added in ACF itself.
 *
 * Everything is off unless wp-config.php defines:
 *   define('VSS_PUSH_ENABLED', true);
 *   define('VSS_APP_URL', 'https://www.vastrasidan.se'); // the app, no trailing slash
 *   define('VSS_CRON_KEY', '...');                       // the app's CRON_KEY
 *
 * Turning VSS_PUSH_ENABLED off leaves the WP-Cron event `vss_send_trip_notifications` scheduled, but
 * its action is then not registered, so it does nothing. To remove it:
 *   wp cron event delete vss_send_trip_notifications
 * or wp_clear_scheduled_hook('vss_send_trip_notifications').
 */

if (! defined('ABSPATH')) {
    exit;
}

if (defined('VSS_PUSH_ENABLED') && VSS_PUSH_ENABLED) {

    /** Fire-and-forget POST to a cron procedure in the app. $input is the tRPC input (null for none). */
    function vss_push_call($procedure, $input = null)
    {
        if (! defined('VSS_APP_URL') || ! defined('VSS_CRON_KEY')) {
            return;
        }
        $url = rtrim(VSS_APP_URL, '/') . '/api/trpc/cron.' . $procedure
            . '?cron-key=' . rawurlencode(VSS_CRON_KEY);
        wp_remote_post($url, array(
            'blocking' => false,
            // WordPress's cURL transport waits for the response even when non-blocking, so keep it short (as spawn_cron does); the app carries on after we disconnect
            'timeout'  => 1,
            'headers'  => array('content-type' => 'application/json'),
            'body'     => wp_json_encode(array('json' => $input)),
        ));
    }

    /** The app's name for a post type we announce, or null for any other post. */
    function vss_push_post_type($post_id)
    {
        if (! is_numeric($post_id)) {
            return null; // ACF also passes 'options', 'user_1' and so on
        }
        $types = array('news' => 'news', 'chronicles' => 'chronicle');
        $type  = get_post_type((int) $post_id);
        return isset($types[$type]) ? $types[$type] : null;
    }

    /** A published post: announce news and chronicles; sync memberships, which announces new ones. */
    function vss_push_notify_post($post_id)
    {
        if (is_numeric($post_id) && get_post_type((int) $post_id) === 'membership') {
            vss_push_call('syncMemberships');
            return;
        }
        $type = vss_push_post_type($post_id);
        if ($type === null) {
            return;
        }
        vss_push_call('notifyWordpressPost', array('postId' => (int) $post_id, 'type' => $type));
    }

    // A post saved in the editor. Priority 30: the parent theme's my_post_title_updater runs on
    // acf/save_post at 20 and rewrites title and slug, and the app should see the result.
    add_action('acf/save_post', function ($post_id) {
        if (! is_numeric($post_id) || wp_is_post_autosave((int) $post_id) || wp_is_post_revision((int) $post_id)) {
            return;
        }
        if (get_post_status((int) $post_id) !== 'publish') {
            return;
        }
        vss_push_notify_post($post_id);
    }, 30);

    // A scheduled post going live.
    add_action('transition_post_status', function ($new_status, $old_status, $post) {
        if ($old_status === 'future' && $new_status === 'publish') {
            vss_push_notify_post($post->ID);
        }
    }, 10, 3);

    // Trip reminders, every ten minutes.
    add_filter('cron_schedules', function ($schedules) {
        $schedules['vss_ten_minutes'] = array(
            'interval' => 600,
            'display'  => 'Var tionde minut',
        );
        return $schedules;
    });

    add_action('init', function () {
        if (! wp_next_scheduled('vss_send_trip_notifications')) {
            wp_schedule_event(time(), 'vss_ten_minutes', 'vss_send_trip_notifications');
        }
    });

    add_action('vss_send_trip_notifications', function () {
        vss_push_call('sendTripNotifications');
    });
}
