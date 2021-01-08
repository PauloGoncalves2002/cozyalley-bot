module.exports = {

    sleep: function sleep(ms) {
        return new Promise(
            resolve => setTimeout(resolve, ms)
        );
    },

    isValidDate: function isValidDate(d) {
        return d instanceof Date && !isNaN(d);
    }
    
}