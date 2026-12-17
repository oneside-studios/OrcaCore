
/**
 * OrcaCore
 * A lightweight HTML5 game development toolkit.
 * Version: 1.0.0
 * Author: Your Studio
 */

const hitboxes = new WeakMap();

const Orca = {

    version: "1.0.0",

    // ==============================
    // COLLISION SYSTEM
    // ==============================

    Collision: {

        /**
         * Assign a hitbox to an object.
         */
        attach(object, options = {}) {

            if (!object || typeof object !== "object") {
                throw new TypeError("Invalid collision object.");
            }

            const hitbox = {
                offsetX: options.offsetX ?? 0,
                offsetY: options.offsetY ?? 0,
                width: options.width ?? object.width,
                height: options.height ?? object.height,
                enabled: true
            };

            hitboxes.set(object, hitbox);

            return object;
        },

        /**
         * Remove an object's hitbox.
         */
        detach(object) {
            return hitboxes.delete(object);
        },

        /**
         * Enable or disable an object's hitbox.
         */
        setEnabled(object, enabled) {
            const hitbox = hitboxes.get(object);

            if (!hitbox) return false;

            hitbox.enabled = Boolean(enabled);
            return true;
        },

        /**
         * Get the current hitbox bounds.
         */
        getBounds(object) {

            const hitbox = hitboxes.get(object);

            if (!hitbox || !hitbox.enabled) return null;

            return {
                x: object.x + hitbox.offsetX,
                y: object.y + hitbox.offsetY,
                width: hitbox.width,
                height: hitbox.height
            };
        },

        /**
         * Check collision between two objects.
         */
        check(a, b) {

            const A = this.getBounds(a);
            const B = this.getBounds(b);

            if (!A || !B) return false;

            return (
                A.x < B.x + B.width &&
                A.x + A.width > B.x &&
                A.y < B.y + B.height &&
                A.y + A.height > B.y
            );
        },

        /**
         * Find all objects colliding with a target.
         */
        checkAll(target, objects) {

            return objects.filter(object =>
                object !== target && this.check(target, object)
            );
        },

        /**
         * Get all registered objects colliding with target.
         */
        checkRegistered(target) {
            return this.checkAll(target, this._objects);
        },

        _objects: [],

        /**
         * Register an object for global collision checks.
         */
        watch(object, options = {}) {

            this.attach(object, options);

            if (!this._objects.includes(object)) {
                this._objects.push(object);
            }

            return object;
        },

        /**
         * Stop watching an object.
         */
        unwatch(object) {

            this._objects = this._objects.filter(
                item => item !== object
            );

            return this.detach(object);
        }

    },

    // ==============================
    // DEBUG SYSTEM
    // ==============================

    Debug: {

        collisions: false,

        color: "#00ff88",

        lineWidth: 2,

        /**
         * Draw all registered hitboxes.
         */
        draw(ctx, objects = Orca.Collision._objects) {

            if (!this.collisions || !ctx) return;

            ctx.save();

            ctx.strokeStyle = this.color;
            ctx.lineWidth = this.lineWidth;

            for (const object of objects) {

                const bounds = Orca.Collision.getBounds(object);

                if (!bounds) continue;

                ctx.strokeRect(
                    bounds.x,
                    bounds.y,
                    bounds.width,
                    bounds.height
                );
            }

            ctx.restore();
        }

    }

};

export default Orca;
